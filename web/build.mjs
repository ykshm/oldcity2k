// Makes web/dist: the pages, the scripts, the WebAssembly module, the test city,
// the packed graphics, the sounds, and the license files. `npm run build` checks the types first.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(WEB);
const DIST = join(WEB, 'dist');
const GRAPHICS = join(ROOT, 'packs/standalone-graphics/graphics');
const AUDIO = join(ROOT, 'packs/standalone-audio');
/** The samples in a second of the sounds in web/dist. They have one channel. */
const SOUND_RATE = 22050;
/** The fire and the siren repeat without a gap, so their end goes over into their start. */
const LOOPED_SOUNDS = ['507.wav', '520.wav'];
const TARGET = 'wasm32-unknown-unknown';
// Cloudflare Pages takes no larger file
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** The origin of the sounds, without the entries of the music, which is not in web/dist. */
function writeSoundOrigins() {
  const { version, approved_on, assets, documented_sources, release_license } = JSON.parse(readFileSync(join(AUDIO, 'provenance.json'), 'utf8'));
  const sounds = assets.filter(({ file }) => file.startsWith('sound/'));
  const used = new Set(sounds.flatMap(({ documented_sources = [] }) => documented_sources));
  const kept = { version, approved_on, assets: sounds, documented_sources: documented_sources.filter(({ key }) => used.has(key)), release_license };
  writeFileSync(join(DIST, 'licenses/provenance.json'), `${JSON.stringify(kept, null, 2)}\n`);
}

/** The first letters of the commit of this build, or nothing when it is not known.
 * Cloudflare Pages gives it in a variable. */
function commit() {
  const git = () => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout;
  const found = (process.env.CF_PAGES_COMMIT_SHA || git() || '').trim();
  return /^[0-9a-f]{7,64}$/i.test(found) ? found.slice(0, 7) : '';
}

function buildModule() {
  const cargo = spawnSync('cargo', ['build', '--release', '--locked', '--lib', '--package', 'sc2k_web', '--target', TARGET], {
    cwd: join(ROOT, 'native'),
    stdio: 'inherit',
    // the browser does not need the function names
    env: { ...process.env, CARGO_PROFILE_RELEASE_STRIP: 'symbols' },
  });

  if (cargo.error) throw cargo.error;
  if (cargo.status !== 0) process.exit(cargo.status ?? 1);

  cpSync(join(process.env.CARGO_TARGET_DIR ?? join(ROOT, 'native/target'), TARGET, 'release/sc2k_web.wasm'), join(DIST, 'sc2k_web.wasm'));
}

// The format of native/web/src/bundle.rs.
function pack(output, folders, files = [], wanted = () => true) {
  const names = [
    ...files,
    ...folders.flatMap((folder) =>
      readdirSync(join(GRAPHICS, folder), { recursive: true })
        .filter((name) => name.endsWith('.png') && wanted(folder, name))
        .map((name) => `${folder}/${name.replaceAll('\\', '/')}`)
        .sort(),
    ),
  ];
  const word = (value) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(value);
    return bytes;
  };
  const parts = [Buffer.from('RSB1'), word(names.length)];

  for (const name of names) {
    const path = Buffer.from(name);
    const bytes = readFileSync(join(GRAPHICS, name));
    parts.push(word(path.length), word(bytes.length), path, bytes);
  }

  writeFileSync(join(DIST, output), Buffer.concat(parts));
  console.log(`${output}: ${names.length} files`);
}

/** The chunks of a WAV file, by name. */
function chunks(bytes) {
  const found = {};
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = bytes.readUInt32LE(at + 4);
    found[bytes.toString('latin1', at, at + 4)] = bytes.subarray(at + 8, at + 8 + size);
    at += 8 + size + (size % 2);
  }
  return found;
}

/** One output sample for each `from / to` input samples, through a low pass (a sinc
 * with a Blackman window), so that the high tones do not come back as false ones. */
function resample(input, from, to, looped) {
  const LOBES = 24;
  const step = from / to;
  // a little below half of the new rate, where the filter must be closed
  const cutoff = (0.92 * Math.min(1, to / from)) / 2;
  const half = LOBES / (2 * cutoff);
  const output = new Float64Array(Math.round(input.length / step));

  for (let at = 0; at < output.length; at++) {
    const middle = at * step;
    let [sum, weights] = [0, 0];
    for (let near = Math.ceil(middle - half); near <= middle + half; near++) {
      const away = near - middle;
      const angle = 2 * Math.PI * cutoff * away;
      const turn = (Math.PI * away) / half;
      const weight = (away === 0 ? 1 : Math.sin(angle) / angle) * (0.42 + 0.5 * Math.cos(turn) + 0.08 * Math.cos(2 * turn));
      const place = looped ? (near + input.length) % input.length : near;
      sum += (input[place] ?? 0) * weight;
      weights += weight;
    }
    output[at] = sum / weights;
  }
  return output;
}

/** One channel, SOUND_RATE and 16 bits. A file that is not above this stays as it is. */
function convertSound(name) {
  const bytes = readFileSync(join(AUDIO, 'sound', name));
  const { 'fmt ': format, data } = chunks(bytes);
  const [kind, channels, rate, bits] = [format.readUInt16LE(0), format.readUInt16LE(2), format.readUInt32LE(4), format.readUInt16LE(14)];
  if (kind !== 1 || bits !== 16) throw new Error(`${name}: only PCM with 16 bits is known`);
  if (channels === 1 && rate <= SOUND_RATE) return bytes;

  const input = Float64Array.from({ length: Math.floor(data.length / 2 / channels) }, (_, at) => {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) sum += data.readInt16LE((at * channels + channel) * 2);
    return sum / channels;
  });
  const to = Math.min(rate, SOUND_RATE);
  const samples = to === rate ? input : resample(input, rate, to, LOOPED_SOUNDS.includes(name));
  const output = Buffer.alloc(44 + samples.length * 2);
  output.write('RIFF', 0, 'latin1');
  output.writeUInt32LE(output.length - 8, 4);
  output.write('WAVEfmt ', 8, 'latin1');
  output.writeUInt32LE(16, 16);
  output.writeUInt16LE(1, 20);
  output.writeUInt16LE(1, 22);
  output.writeUInt32LE(to, 24);
  output.writeUInt32LE(to * 2, 28);
  output.writeUInt16LE(2, 32);
  output.writeUInt16LE(16, 34);
  output.write('data', 36, 'latin1');
  output.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, at) => output.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample))), 44 + at * 2));
  return output;
}

function convertSounds() {
  mkdirSync(join(DIST, 'sounds'));
  const names = readdirSync(join(AUDIO, 'sound')).filter((name) => name.endsWith('.wav'));
  let total = 0;
  for (const name of names) {
    const bytes = convertSound(name);
    writeFileSync(join(DIST, 'sounds', name), bytes);
    total += bytes.length;
  }
  console.log(`sounds: ${names.length} files, ${total} bytes`);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, 'licenses'), { recursive: true });
buildModule();
await build({
  entryPoints: { main: join(WEB, 'src/main.ts'), style: join(WEB, 'src/style.css'), 'check-export': join(WEB, 'src/check/export.ts') },
  outdir: DIST,
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['safari16', 'chrome110'],
  // copied below, and fetched only when the player chooses the font made of dots
  external: ['*.woff2'],
  // src/version.ts shows them
  define: { BUILD_COMMIT: JSON.stringify(commit()), BUILD_TIME: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
});
for (const name of ['index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png']) cpSync(join(WEB, 'src', name), join(DIST, name));
cpSync(join(WEB, 'src/check/export.html'), join(DIST, 'check-export.html'));
cpSync(join(ROOT, 'game/tests/fixtures/cities/generated-128.SC2'), join(DIST, 'generated-128.SC2'));
mkdirSync(join(DIST, 'fonts'));
for (const style of ['Regular', 'Bold']) cpSync(join(WEB, `src/fonts/PixelMplus12-OldCity-${style}.woff2`), join(DIST, `fonts/PixelMplus12-OldCity-${style}.woff2`));
cpSync(join(WEB, 'src/fonts/PixelMplus-LICENSE.txt'), join(DIST, 'licenses/PixelMplus-LICENSE.txt'));
pack('graphics.bin', ['masters', 'semantics'], ['pack.json', 'palette.png']);
// the frames of the animations, which the page can load after the first picture
const isFrame = (folder, name) => folder === 'animation' && !name.endsWith('-light.png');
pack('animation.bin', ['animation'], ['pack.json'], isFrame);
// no code reads these yet: lightmaps, and interface images
pack('graphics-extra.bin', ['animation', 'lights', 'ui'], [], (folder, name) => !isFrame(folder, name));
convertSounds();
cpSync(join(ROOT, 'LICENSE'), join(DIST, 'licenses/LICENSE.txt'));
// as .txt, so that every browser shows it
cpSync(join(ROOT, 'THIRD_PARTY_NOTICES.md'), join(DIST, 'licenses/THIRD_PARTY_NOTICES.txt'));
cpSync(join(GRAPHICS, 'LICENSE-STATUS.txt'), join(DIST, 'licenses/graphics.txt'));
writeSoundOrigins();
cpSync(join(ROOT, 'game/assets/licenses/CC-BY-4.0.txt'), join(DIST, 'licenses/CC-BY-4.0.txt'));

for (const name of readdirSync(DIST, { recursive: true })) {
  if (statSync(join(DIST, name)).size >= MAX_FILE_BYTES) throw new Error(`${name} is 25 MiB or larger`);
}
