// Makes a new city and plays it with the engine of web/dist in headless Chrome,
// and compares terrain, pictures, edits, events, status, the saved city and the
// saved state with the native play_city runs. The second city has a fire: in the
// middle of it this page saves, opens the save in a new module, and goes on
// there, which the native run does not do. Then it opens broken files, and
// measures times.
//
// node check_city.cjs <web/dist> <folder of play_city> <city with a fire> <seed> <days> <days of the fire city>
const { chromium } = require('playwright');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const [dist, folder, fireCity, seed, days, fireDays] = process.argv.slice(2);
const web = path.join(__dirname, '../../../web');
const engine = require(path.join(web, 'node_modules/esbuild')).buildSync({
  entryPoints: [path.join(web, 'src/engine.ts')],
  bundle: true,
  format: 'esm',
  write: false,
}).outputFiles[0].contents;
const files = {
  '/blank.html': ['text/html', '<!doctype html><link rel="icon" href="data:,">'],
  '/engine.js': ['text/javascript', engine],
  '/fire': ['application/octet-stream', fs.readFileSync(fireCity)],
  '/city': ['application/octet-stream', fs.readFileSync(path.join(dist, 'generated-128.SC2'))],
  '/sc2k_web.wasm': ['application/wasm', fs.readFileSync(path.join(dist, 'sc2k_web.wasm'))],
  '/graphics.bin': ['application/octet-stream', fs.readFileSync(path.join(dist, 'graphics.bin'))],
};
const server = http.createServer((request, response) => {
  const file = files[new URL(request.url, 'http://localhost').pathname];
  if (!file) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': file[0] }).end(file[1]);
});

// runs in the page
async function play({ seed, days, fireDays }) {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const graphics = await bytes('/graphics.bin');
  const load = async () => {
    const engine = await Engine.load('/sc2k_web.wasm');
    engine.decodeGraphics(graphics);
    engine.deriveGraphics();
    return engine;
  };
  const text = (data) => Array.from(data, (byte) => String.fromCharCode(byte)).join('');
  const same = (a, b) => a.length === b.length && a.every((byte, at) => byte === b[at]);
  const hash = (image) => {
    let value = 0x811c9dc5;
    for (const pixel of new Uint32Array(image.data.buffer, image.data.byteOffset, image.data.length / 4)) value = Math.imul(value ^ pixel, 0x01000193) >>> 0;
    return value;
  };
  const checks = [];
  const showEvents = (engine, lines) => {
    for (const { kind, ...values } of engine.events()) lines.push([kind[0].toUpperCase() + kind.slice(1), ...Object.values(values)].join(' '));
  };
  const pass = (engine, clock) => {
    clock.now += 200;
    engine.advance(200, clock.now);
    while (engine.status().question) engine.answer(false);
  };
  // `each` may give another engine to go on with
  const run = async (engine, days, lines, each) => {
    engine.setSpeed(4);
    showEvents(engine, lines);
    const last = engine.status().ageInDays + days;
    const clock = { now: 0 };

    while (engine.status().ageInDays < last) {
      const before = engine.status().ageInDays;
      pass(engine, clock);
      showEvents(engine, lines);
      const status = engine.status();
      if (Math.floor(status.ageInDays / 25) !== Math.floor(before / 25)) lines.push(`status ${Object.values(status).join(' ')}`);
      engine = (await each?.(engine, status)) ?? engine;
    }

    const save = engine.saveGame();
    return { engine, lines, city: btoa(text(save.city)), state: btoa(text(save.state)) };
  };

  // a new city
  const engine = await load();
  engine.openCity(await bytes('/city'), 1);
  const before = engine.saveCity();
  const lines = [];
  const pictures = [];
  [
    [true, false, 0, 47, 0],
    [true, true, 47, 20, 47],
    [false, false, 25, 0, 5],
    [false, true, 12, 5, 15],
  ].forEach(([ocean, river, hills, water, trees], at) => {
    lines.push(`terrain ${Object.values(engine.makeTerrain({ ocean, river, hills, water, trees }, seed + at)).join(' ')}`);
    const image = engine.terrainPicture(0);
    lines.push(`picture ${image.width} ${image.height} ${hash(image)}`);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    canvas.getContext('2d').putImageData(image, 0, 0);
    pictures.push(canvas.toDataURL());
  });
  checks.push([same(before, engine.saveCity()), 'the terrains leave the open city as it was']);
  engine.foundCity({ difficulty: 1, year: 1950, name: 'Test Town みなと', mayor: 'Tester' });
  engine.setSpeed(1);
  const edge = engine.status().edge;

  const edits = (at) =>
    [
      [38, 1, 2, 1, 2],
      [72, 0, 5, 15, 5],
      [108, 4, 1, 9, 3],
      [120, 10, 1, 12, 3],
      [132, 4, 6, 11, 9],
      [36, 4, 4, 12, 4],
      [36, 12, 5, 12, 6],
    ].map(([tool, x0, y0, x1, y1]) => {
      const [x, y] = [at % edge, Math.floor(at / edge)];
      return [tool, { x: x + x0, y: y + y0 }, { x: x + x1, y: y + y1 }];
    });
  const fits = (edit) => {
    const plan = engine.plan(...edit);
    return plan.state === 1 && plan.tiles.every((tile) => !tile.reason);
  };
  let place = 0;
  while (place < edge * edge && !edits(place).every(fits)) place++;
  lines.push(`place ${place}`);
  for (const edit of edits(place)) {
    const { options, sounds, tiles, ...done } = engine.build(...edit);
    lines.push([...Object.values(done), ...options.flatMap(({ answer, cost }) => [answer, cost]), ...sounds].join(' '));
  }

  const town = await run(engine, days, lines);
  const summary = engine.summary(engine.saveCity());
  const status = engine.status();
  checks.push([
    summary.name === 'Test Town' && status.population > 0 && ['year', 'month', 'population', 'funds'].every((name) => summary[name] === status[name]),
    `the summary of the save: ${JSON.stringify(summary)}`,
  ]);

  // a fire, with a save in the middle
  const second = await load();
  second.openCity(await bytes('/fire'), 1);
  let burning = 0;
  let moved = false;
  const fire = await run(second, fireDays, [], async (engine, status) => {
    if (!status.disaster || ++burning !== 3) return null;
    const save = engine.saveGame();
    const fresh = await load();
    moved = fresh.openGame(save, 12345);
    checks.push([fresh.status().disaster === status.disaster, `disaster ${status.disaster} burns on in the new module`]);
    checks.push([fresh.summary(save.city).inDisaster === 1, 'the summary tells of the disaster']);
    return fresh;
  });
  checks.push([moved, 'the state fits its file']);

  // broken files
  const city = new Uint8Array(await bytes('/city'));
  const kept = engine.saveGame();
  const refuses = (file) => {
    for (const open of [() => engine.openCity(file, 1), () => engine.summary(file)]) {
      try {
        open();
        return false;
      } catch (error) {
        if (error.cause) throw error;
      }
    }
    return true;
  };
  const bad = [new Uint8Array(), new Uint8Array(20), text(city).length && new TextEncoder().encode('Hello, this is no city.'), city.slice(1), city.slice(0, -1), city.slice(0, 40000)];
  checks.push([bad.every(refuses), `${bad.length} broken files are refused`]);
  const after = engine.saveGame();
  checks.push([same(kept.city, after.city) && same(kept.state, after.state), 'the open city stays through them']);
  checks.push([engine.openGame({ city, state: new Uint8Array(100) }, 1) === false, 'a wrong state gives the plain city']);

  // one changed byte: many of these still open, and none may trap
  let opened = 0;
  let value = 7;
  const next = (limit) => (value = (Math.imul(value, 1103515245) + 12345) >>> 0) % limit;
  for (let round = 0; round < 1500; round++) {
    const file = city.slice();
    file[12 + next(file.length - 12)] = next(256);
    try {
      engine.openCity(file, 1);
    } catch (error) {
      if (error.cause) throw error;
      continue;
    }
    opened++;
    const clock = { now: 0 };
    engine.setSpeed(4);
    for (let tick = 0; tick < 30; tick++) pass(engine, clock);
  }
  checks.push([opened > 100, `${opened} of 1500 files with one wrong byte open and run 30 days, and none traps`]);

  // times
  const times = {};
  const measure = (name, run, count = 100) => {
    const samples = Array.from({ length: count }, () => {
      const start = performance.now();
      run();
      return performance.now() - start;
    }).sort((a, b) => a - b);
    times[name] = { median: samples[count >> 1], worst: samples[count - 1] };
  };
  engine.openCity(city, 1);
  measure('saveCity', () => engine.saveCity());
  measure('saveGame', () => engine.saveGame());
  const save = engine.saveGame();
  measure('summary', () => engine.summary(save.city));
  measure('openCity', () => engine.openCity(save.city, 1));
  measure('openGame', () => engine.openGame(save, 1));
  const options = { ocean: true, river: true, hills: 20, water: 20, trees: 25 };
  let round = 0;
  measure('makeTerrain', () => engine.makeTerrain(options, round++));
  for (const [view, name] of ['small', 'medium', 'large'].entries()) measure(`terrainPicture ${name}`, () => engine.terrainPicture(view), 10);
  measure('foundCity', () => {
    engine.makeTerrain(options, round++);
    engine.foundCity({ difficulty: 1, year: 1900, name: '', mayor: '' });
  });
  engine.setSpeed(4);
  let now = 0;
  measure('advance and events', () => {
    engine.advance(200, (now += 200));
    engine.events();
  }, 1000);

  return { town: { ...town, engine: null }, fire: { ...fire, engine: null }, checks, pictures, times, stateBytes: save.state.length, memory: engine.memoryBytes };
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const problems = [];
  page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
    if (!ok) problems.push(text);
  };

  await page.goto(`http://127.0.0.1:${server.address().port}/blank.html`);
  const result = await page.evaluate(play, { seed: Number(seed), days: Number(days), fireDays: Number(fireDays) });
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

  for (const name of ['town', 'fire']) {
    const { lines, city, state } = result[name];
    const native = fs.readFileSync(path.join(folder, `${name}.log`), 'utf8').trimEnd().split('\n');
    const first = native.findIndex((line, at) => line !== lines[at]);
    if (first >= 0) console.log(`line ${first + 1}\n  web    ${lines[first]}\n  native ${native[first]}`);
    check(first < 0 && lines.length === native.length, `${name}: ${native.length} lines match the native ones`);
    for (const [part, data, file] of [
      ['city', city, `${name}.sc2`],
      ['state', state, `${name}.sc2.state`],
    ]) {
      const [web, expected] = [Buffer.from(data, 'base64'), fs.readFileSync(path.join(folder, file))];
      check(web.equals(expected), `${name}: saved ${part} ${hash(web)}, native ${hash(expected)}, ${web.length} bytes`);
    }
  }

  result.checks.forEach(([ok, text]) => check(ok, text));
  result.pictures.forEach((url, at) => fs.writeFileSync(path.join(folder, `terrain-${at}.png`), Buffer.from(url.split(',')[1], 'base64')));
  for (const [name, { median, worst }] of Object.entries(result.times)) {
    console.log(`     ${name}: median ${median.toFixed(2)} ms, worst ${worst.toFixed(2)} ms`);
  }
  console.log(`     state ${result.stateBytes} bytes, memory ${(result.memory / 2 ** 20).toFixed(1)} MiB`);

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages');
  process.exitCode = problems.length ? 1 : 0;
})();
