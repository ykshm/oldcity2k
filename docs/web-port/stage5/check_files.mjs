// Compares the sounds of web/dist with the originals, and checks the rules of
// web/src/soundgate.ts with the cases of native/core/audio. Refer to ../stage5.md.
//
// node check_files.mjs <root of the repository>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(process.argv[2]);
const [from, to] = [path.join(root, 'packs/standalone-audio/sound'), path.join(root, 'web/dist/sounds')];
let failures = 0;
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failures++;
};

/** The first channel mix of a WAV file with 16 bits. */
function read(file) {
  const bytes = readFileSync(file);
  let [channels, rate, bits, data] = [0, 0, 0, null];
  for (let at = 12; at + 8 <= bytes.length; ) {
    const [name, size] = [bytes.toString('latin1', at, at + 4), bytes.readUInt32LE(at + 4)];
    if (name === 'fmt ') [channels, rate, bits] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 12), bytes.readUInt16LE(at + 22)];
    if (name === 'data') data = bytes.subarray(at + 8, at + 8 + size);
    at += 8 + size + (size % 2);
  }
  const samples = Float64Array.from({ length: data.length / 2 / channels }, (_, at) => {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) sum += data.readInt16LE((at * channels + channel) * 2);
    return sum / channels;
  });
  return { channels, rate, bits, samples, bytes: bytes.length };
}
/** The strength of a tone in the first 0.12 seconds. */
function tone({ rate, samples }, frequency) {
  const count = Math.min(samples.length, Math.floor(rate * 0.12));
  let [real, imaginary] = [0, 0];
  for (let at = 0; at < count; at++) {
    const value = samples[at] * (0.5 - 0.5 * Math.cos((2 * Math.PI * at) / count));
    const angle = (2 * Math.PI * frequency * at) / rate;
    real += value * Math.cos(angle);
    imaginary += value * Math.sin(angle);
  }
  return Math.hypot(real, imaginary) / count;
}

const names = readdirSync(to);
check(names.length === 30 && names.join() === readdirSync(from).filter((name) => name.endsWith('.wav')).join(), `${names.length} sounds with the names of the originals`);
let total = 0;
for (const name of names) {
  const [old, now] = [read(path.join(from, name)), read(path.join(to, name))];
  total += now.bytes;
  let [error, sum] = [0, 0];
  for (let frequency = 100; frequency < 9000; frequency += 97) {
    const [a, b] = [tone(old, frequency), tone(now, frequency)];
    error += (a - b) ** 2;
    sum += a * a;
  }
  const level = 10 * Math.log10(error / sum);
  const same = now.channels === 1 && now.rate === 22050 && now.bits === 16 && Math.abs(now.samples.length / now.rate - old.samples.length / old.rate) < 1 / now.rate;
  check(same && level < -40, `${name} ${old.channels} channels ${old.rate} Hz ${(old.samples.length / old.rate).toFixed(2)} s, ${old.bytes} -> ${now.bytes} bytes; tones below 9 kHz differ by ${level.toFixed(0)} dB`);
}
console.log(`     ${total} bytes in all`);

const dist = path.join(root, 'web/dist');
const files = readdirSync(dist, { recursive: true }).filter((name) => statSync(path.join(dist, name)).isFile()).map((name) => [name, statSync(path.join(dist, name)).size]);
const largest = files.reduce((most, file) => (file[1] > most[1] ? file : most));
check(largest[1] < 25 * 2 ** 20, `web/dist: ${files.reduce((sum, [, size]) => sum + size, 0)} bytes, the largest file is ${largest.join(' ')}`);
check(!files.some(([name]) => /mp3|sf2|mid$/i.test(name)), 'no music and no sound font');
const origins = readFileSync(path.join(dist, 'licenses/provenance.json'), 'utf8');
const all = JSON.parse(readFileSync(path.join(root, 'packs/standalone-audio/provenance.json'), 'utf8'));
const { assets, documented_sources: sources, ...rest } = JSON.parse(origins);
const wanted = all.assets.filter(({ file }) => file.startsWith('sound/'));
check(assets.length === 30 && JSON.stringify(assets) === JSON.stringify(wanted), `the origins of the ${assets.length} sounds are beside the licenses, unchanged`);
check(wanted.flatMap(({ documented_sources = [] }) => documented_sources).every((key) => sources.some((source) => source.key === key)) && rest.release_license.license === 'CC-BY-4.0', `with their ${sources.length} sources and the license`);
const titles = all.assets.filter(({ file }) => file.startsWith('music/')).map(({ title }) => title);
const older = all.music_title_revisions.flatMap(({ changes }) => changes.flatMap(({ title_before, title_after }) => [title_before, title_after]));
// one title is also the name of the project, which stands in the attribution
const text = origins.replace('Reticulating Splines assets', '');
check(titles.length > 0 && ![...titles, ...older, 'music/'].some((title) => text.includes(title)), `and nothing about the music (${titles.length + older.length} titles are not there)`);

// the rules
const { buildSync } = createRequire(path.join(root, 'web/package.json'))('esbuild');
const code = buildSync({ entryPoints: [path.join(root, 'web/src/soundgate.ts')], bundle: true, format: 'esm', write: false }).outputFiles[0].text;
const { SoundGate } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
const source = readFileSync(path.join(root, 'native/core/audio/src/wave_gate.rs'), 'utf8');
const times = (text, name) => text.match(new RegExp(`${name}[^=]*= \\[([^\\]]*)\\]`))[1].match(/\d+/g).join();
check(times(source, 'RAW_DURATION_MSEC') === times(readFileSync(path.join(root, 'web/src/soundgate.ts'), 'utf8'), 'DURATIONS'), 'the same table of durations as wave_gate.rs');

let gate = new SoundGate();
const ask = (...request) => Number(gate.request(...request));
let answers = [ask(509, false, true), ask(509, false, true)];
gate.advance(10000);
answers.push(ask(509, false, true));
check(answers.join() === '1,0,1', 'an event of the city waits 10 s');
gate = new SoundGate();
answers = [ask(510, true, true), ask(510, true, true), ask(504, true, true)];
gate.advance(1000);
answers.push(ask(504, false, true), ask(510, true, true));
gate.advance(14000);
answers.push(ask(510, true, true));
check(answers.join() === '1,0,1,1,0,1', 'a vehicle waits 15 s, an explosion 1 s');
gate = new SoundGate();
answers = [ask(513, false, false), ask(513, false, false), ask(500, false, false), ask(499, false, false), ask(530, false, false)];
gate = new SoundGate();
answers.push(ask(513, false, false));
gate.advance(600);
answers.push(ask(513, false, false));
check(answers.join() === '1,0,1,0,0,1,1', 'the same sound of the player waits 0.6 s, unknown numbers never play');
gate = new SoundGate();
const loops = [];
gate.requestLoop(520, 3);
gate.requestLoop(507, -1);
gate.advance(200 * 13 * 3 - 1);
loops.push(gate.loop);
gate.advance(1);
loops.push(gate.loop);
gate.advance(200000);
loops.push(gate.loop);
gate.endLoop();
loops.push(gate.loop);
gate.requestLoop(520, 3);
gate.advance(200 * 13 * 3);
loops.push(gate.loop);
check(loops.join() === '520,507,507,,', 'the fire waits for three plays of the siren, and loops until the end');
process.exitCode = failures ? 1 : 0;
