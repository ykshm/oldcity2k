// Runs the calls of a script with web/src/engine.ts in Chrome, and compares
// every printed value, painted pixel and saved byte with `land_city`. With
// `--time` it then measures the terrain tools and the hidden parts.
//
// NODE_PATH=$(npm root -g) node check_land.cjs <city> <script> <native output> <native city file> [--time]
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '../../..');
const esbuild = require(path.join(root, 'web/node_modules/esbuild'));
const [cityPath, scriptPath, outputPath, savedPath, timing] = process.argv.slice(2);

async function main() {
  const bundle = await esbuild.build({ entryPoints: [path.join(root, 'web/src/engine.ts')], bundle: true, format: 'esm', write: false });
  const dist = (name) => fs.readFileSync(path.join(root, 'web/dist', name));
  const files = {
    '/': ['text/html', Buffer.from('<!doctype html><title>check</title>')],
    '/engine.js': ['text/javascript', Buffer.from(bundle.outputFiles[0].contents)],
    '/city': ['application/octet-stream', fs.readFileSync(cityPath)],
    '/graphics': ['application/octet-stream', dist('graphics.bin')],
    '/animation': ['application/octet-stream', dist('animation.bin')],
    '/wasm': ['application/wasm', dist('sc2k_web.wasm')],
  };
  const server = http.createServer((request, response) => {
    const file = files[request.url];
    response.writeHead(file ? 200 : 404, { 'content-type': file ? file[0] : 'text/plain' });
    response.end(file?.[1]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await browser.newPage({ viewport: { width: 393, height: 736 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => errors.push(message.text()));
  // no picture of the tab
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(play, fs.readFileSync(scriptPath, 'utf8'));
  const times = timing ? await page.evaluate(measure) : {};
  await browser.close();
  server.close();

  const native = fs.readFileSync(outputPath, 'utf8').replace(/\n$/, '').split('\n');
  const first = native.findIndex((line, at) => line !== result.lines[at]);

  if (first >= 0 || native.length !== result.lines.length) {
    const call = native.slice(0, first + 1).findLast((line) => line.startsWith('> '));
    errors.push(`line ${first + 1} of ${native.length} (${result.lines.length} in Chrome), after ${call}
native ${native[first]?.slice(0, 500)}
chrome ${result.lines[first]?.slice(0, 500)}`);
  }

  for (const [name, bytes] of [['', result.city], ['.state', result.state]]) {
    if (!fs.readFileSync(savedPath + name).equals(Buffer.from(bytes, 'base64'))) errors.push(`the saved bytes differ: ${savedPath}${name}`);
  }

  errors.push(...result.refusals);
  for (const [name, value] of Object.entries(times)) console.log(`     ${name}: ${value}`);
  errors.forEach((error) => console.error(error));
  console.log(errors.length ? 'FAIL' : `PASS: ${native.length} lines, the pictures and the saved city are as the native ones`);
  process.exitCode = errors.length ? 1 : 0;
}

/** In the page: the calls of the script, printed as `land_city` prints them. */
async function play(script) {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const engine = await Engine.load('/wasm');
  engine.decodeGraphics(await bytes('/graphics'));
  engine.deriveGraphics();
  const animation = await bytes('/animation');
  for (let at = 0; at < engine.decodeAnimations(animation, at, 20); at += 20);
  engine.openCity(await bytes('/city'), 1);
  engine.setSpeed(1);

  const lines = [];
  const refusals = [];
  const print = (...values) => lines.push(values.flat(9).join(' '));
  const hash = (data) => {
    let value = 0x811c9dc5;
    for (let at = 0; at < data.length; at++) value = Math.imul(value ^ data[at], 0x01000193);
    return value >>> 0;
  };
  const showPlan = (plan) => {
    const { options, sounds, tiles, ...numbers } = plan;
    print(Object.values(numbers).map(Number), options.map(Object.values), sounds);
    print(tiles.map(Object.values));
  };
  // what the terrain editor does not allow
  const refuse = (name, call) => {
    try {
      call();
      refusals.push(`${name} works in the terrain editor`);
    } catch (error) {
      if (!String(error).includes('The terrain editor is open')) refusals.push(`${name}: ${error}`);
    }
  };
  let now = 0;

  for (const line of script.split('\n').filter((line) => line && !line.startsWith('#'))) {
    lines.push(`> ${line}`);
    const [command, ...words] = line.split(' ');
    const n = words.map(Number);
    const place = (at) => ({ x: n[at], y: n[at + 1] });

    switch (command) {
      case 'terrain':
        engine.makeTerrain({ ocean: n[0] === 1, river: n[1] === 1, hills: n[2], water: n[3], trees: n[4] }, n[5]);
        print(engine.numbers());
        break;
      case 'picture':
        print(hash(engine.terrainPicture(n[0]).data));
        break;
      case 'edit':
        engine.openTerrainEditor();
        refuse('advance', () => engine.advance(200, now));
        refuse('setSpeed', () => engine.setSpeed(2));
        refuse('plan', () => engine.plan(72, place(0), place(0)));
        refuse('build', () => engine.build(72, { x: 1, y: 1 }, { x: 2, y: 1 }));
        refuse('saveGame', () => engine.saveGame());
        refuse('startDisaster', () => engine.startDisaster(1, { x: 1, y: 1 }));
        refuse('showUnderground', () => engine.showUnderground(true));
        refuse('openTerrainEditor', () => engine.openTerrainEditor());
        refuse('makeTerrain', () => engine.makeTerrain({ ocean: false, river: false, hills: 1, water: 1, trees: 1 }, 1));
        break;
      case 'close':
        engine.closeTerrainEditor(n[0] === 1);
        break;
      case 'facts':
        engine.terrainFacts();
        print(engine.numbers());
        break;
      case 'tools':
        print(engine.landTools().map(Object.values));
        break;
      case 'land': {
        const options = { brush: n[5], round: n[6] === 1, levels: n[7], density: n[8] };
        for (const call of ['planLand', 'buildLand']) {
          const { seaLevel, levels, ...plan } = engine[call](n[0], place(1), place(3), options);
          print(seaLevel, levels);
          showPlan(plan);
        }
        break;
      }
      case 'found':
        engine.foundCity({ difficulty: n[0], year: n[1], name: 'Test', mayor: 'Mayor' });
        break;
      case 'hide':
        engine.hide(n[0]);
        break;
      case 'open':
        engine.openView(n[0]);
        break;
      case 'under':
        engine.showUnderground(n[0] === 1);
        break;
      case 'turn':
        engine.turn(n[0] === 1);
        break;
      case 'sync':
        print(engine.syncView(n[0], 256));
        break;
      case 'paint': {
        const { width, height } = engine.viewSize(n[0]);
        print(hash(engine.paint(n[0], 0, 0, width, height, n[1]).data));
        break;
      }
      case 'build':
        showPlan(engine.build(n[0], place(1), place(3), { connection: true }));
        break;
      case 'undo':
        print(Number(engine.undo()));
        break;
      case 'query':
        engine.query(n[0], n[1]);
        print(engine.numbers());
        break;
      case 'connections':
        for (const sign of engine.connections()) print(Object.values(sign));
        break;
      case 'days': {
        engine.setSpeed(4);
        const last = engine.status().ageInDays + n[0];
        while (engine.status().ageInDays < last) {
          now += 200;
          engine.advance(200, now);
          while (engine.status().question) engine.answer(false);
        }
        engine.setSpeed(1);
        break;
      }
      case 'status':
        engine.status();
        print(engine.numbers());
        break;
      default:
        throw new Error(`${line}: not a command`);
    }
  }

  const base64 = (data) => {
    let text = '';
    for (const byte of data) text += String.fromCharCode(byte);
    return btoa(text);
  };
  const { city, state } = engine.saveGame();
  return { lines, refusals, city: base64(city), state: base64(state) };
}

/** In the page: how long the terrain tools and the hidden parts take, as text for each name. */
async function measure() {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const engine = await Engine.load('/wasm');
  engine.decodeGraphics(await bytes('/graphics'));
  engine.deriveGraphics();
  const times = {};
  const time = (run) => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  const note = (name, samples) => {
    samples.sort((a, b) => a - b);
    const ms = (value) => `${value.toFixed(1)} ms`;
    times[name] = `median ${ms(samples[samples.length >> 1])}, worst ${ms(samples.at(-1))} (${samples.length} times)`;
  };
  const REGION = 256;
  const repeat = (count, run) => Array.from({ length: count }, (_, at) => time(() => run(at)));
  const paintTwelve = (view) => {
    for (let at = 0; at < 12; at++) engine.paint(view, (4 + (at % 3)) * REGION, (2 + Math.floor(at / 3)) * REGION, REGION, REGION);
  };

  engine.openCity(await bytes('/city'), 1);
  engine.setSpeed(1);
  for (const view of [1, 2]) {
    engine.openView(view);
    engine.syncView(view, REGION);
    paintTwelve(view);
    for (const [name, parts] of [['buildings', 1], ['networks', 2], ['water', 4], ['trees', 8], ['zones view', 16]]) {
      const [syncs, paints] = [[], []];
      let regions = 0;
      for (let at = 0; at < 10; at++) {
        engine.hide(at % 2 ? 0 : parts);
        syncs.push(time(() => (regions = engine.syncView(view, REGION).length)));
        paints.push(time(() => paintTwelve(view)));
      }
      note(`view ${view}, ${name}: sync, ${regions} regions change`, syncs);
      note(`view ${view}, ${name}: paint 12 regions of 256 pixels`, paints);
    }
    const { width, height } = engine.viewSize(view);
    times[`view ${view}: all regions`] = Math.ceil(width / REGION) * Math.ceil(height / REGION);
    engine.closeView(view);
  }

  engine.makeTerrain({ ocean: true, river: true, hills: 20, water: 20, trees: 20 }, 7);
  note('open the terrain editor', repeat(1, () => engine.openTerrainEditor()));
  engine.openView(2);
  engine.syncView(2, REGION);
  const center = { x: 64, y: 64 };
  for (const [name, tool, start, options] of [
    ['raise, 1 tile', 2, center, {}],
    ['raise, 16 x 16 tiles', 2, { x: 49, y: 49 }, {}],
    ['stretch, 10 levels', 5, center, { levels: 10 }],
    ['level, brush 5, 16 tiles', 1, { x: 49, y: 64 }, { brush: 5 }],
    ['raise the sea', 6, center, {}],
    ['water, brush 15', 13, center, { brush: 15 }],
    ['stream', 14, center, {}],
    ['trees, brush 15', 12, center, { brush: 15 }],
    ['forest, brush 15', 15, center, { brush: 15 }],
  ]) {
    note(`${name}: plan`, repeat(10, () => engine.planLand(tool, start, center, options)));
    const syncs = [];
    const builds = repeat(5, () => engine.buildLand(tool, start, center, options));
    engine.undo();
    engine.syncView(2, REGION);
    for (let at = 0; at < 5; at++) {
      engine.buildLand(tool, start, center, options);
      syncs.push(time(() => engine.syncView(2, REGION)));
      engine.undo();
      engine.syncView(2, REGION);
    }
    note(`${name}: build`, builds);
    note(`${name}: sync of view 2`, syncs);
  }
  note('close the terrain editor', repeat(1, () => engine.closeTerrainEditor(true)));
  note('start the city', repeat(1, () => engine.foundCity({ difficulty: 1, year: 2000, name: 'Test', mayor: 'Mayor' })));

  return times;
}

main();
