// Runs the calls of turn.txt with web/src/engine.ts in Chrome, and compares
// every printed value, painted pixel and saved byte with `turn_city`. Then it
// measures the turn, and the animations in the part of the test city that a
// phone shows.
//
// NODE_PATH=$(npm root -g) node check_turn.cjs <city> <script> <native output> <native city file> <test city>
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '../../..');
const esbuild = require(path.join(root, 'web/node_modules/esbuild'));
const [cityPath, scriptPath, outputPath, savedPath, testPath] = process.argv.slice(2);

async function main() {
  const bundle = await esbuild.build({ entryPoints: [path.join(root, 'web/src/engine.ts')], bundle: true, format: 'esm', write: false });
  const dist = (name) => fs.readFileSync(path.join(root, 'web/dist', name));
  const files = {
    '/': ['text/html', Buffer.from('<!doctype html><title>check</title>')],
    '/engine.js': ['text/javascript', Buffer.from(bundle.outputFiles[0].contents)],
    '/city': ['application/octet-stream', fs.readFileSync(cityPath)],
    '/test': ['application/octet-stream', fs.readFileSync(testPath)],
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
  const times = await page.evaluate(measure);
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

  for (const [name, value] of Object.entries(times)) console.log(`     ${name}: ${value}`);
  errors.forEach((error) => console.error(error));
  console.log(errors.length ? 'FAIL' : `PASS: ${native.length} lines, the pictures and the saved city are as the native ones`);
  process.exitCode = errors.length ? 1 : 0;
}

/** In the page: the calls of the script, printed as `turn_city` prints them. */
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
  const print = (...values) => lines.push(values.flat(9).join(' '));
  const hash = (data) => {
    let value = 0x811c9dc5;
    for (let at = 0; at < data.length; at++) value = Math.imul(value ^ data[at], 0x01000193);
    return value >>> 0;
  };
  const showPlan = (plan) => {
    const { options, sounds, tiles, ...numbers } = plan;
    print(Object.values(numbers), options.map(Object.values), sounds);
    print(tiles.map(Object.values));
  };
  let now = 0;
  const tick = () => {
    now += 200;
    engine.advance(200, now);
    while (engine.status().question) engine.answer(false);
  };

  for (const line of script.split('\n').filter((line) => line && !line.startsWith('#'))) {
    lines.push(`> ${line}`);
    const [, call, , text = ''] = line.match(/^(.*?)( = (.*))?$/);
    const [command, ...words] = call.split(' ');
    const n = words.map(Number);
    const place = (at) => ({ x: n[at], y: n[at + 1] });

    switch (command) {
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
      case 'animated':
        print(engine.animated(n[0], 256, { x: n[1], y: n[2], width: n[3], height: n[4] }).map(Object.values));
        break;
      case 'build':
        showPlan(engine.plan(n[0], place(1), place(3)));
        showPlan(engine.build(n[0], place(1), place(3)));
        break;
      case 'undo':
        print(Number(engine.undo()));
        break;
      case 'query':
        print(Object.values(engine.query(n[0], n[1])));
        break;
      case 'fire':
        print(Number(engine.startDisaster(1, place(0))));
        break;
      case 'unit':
        print(Object.values(engine.sendUnit(...n)));
        break;
      case 'days': {
        engine.setSpeed(4);
        const last = engine.status().ageInDays + n[0];
        while (engine.status().ageInDays < last) tick();
        engine.setSpeed(1);
        break;
      }
      case 'ticks':
        engine.setSpeed(4);
        for (let at = 0; at < n[0]; at++) tick();
        engine.setSpeed(1);
        break;
      case 'events':
        engine.events();
        print(engine.numbers());
        break;
      case 'show': {
        engine.status();
        print(engine.numbers());
        const { nationalPopulation, cities } = engine.neighbors();
        print(nationalPopulation, cities.map(Object.values));
        const { units, ...emergency } = engine.emergency();
        print(Object.values(emergency), units.map(Object.values));
        for (let kind = 0; kind < 18; kind++) print(hash(engine.dataMap(kind)));
        for (const { label, x, y, left, top, text } of engine.signs()) {
          print(label, x, y, text);
          const corners = engine.tileCorners(x, y);
          const middle = [0, 1].map((side) => corners.reduce((sum, corner) => sum + corner[side] / 4, 0));
          if (middle[0] !== left || middle[1] !== top) throw new Error(`the place of the sign ${label}`);
        }
        break;
      }
      case 'tile': {
        const corners = engine.tileCorners(n[0], n[1]);
        print(corners);
        const tile = engine.tileAt((corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2);
        print(tile ? Object.values(tile) : [-1, -1]);
        break;
      }
      case 'sign':
        engine.setSign(n[0], n[1], text);
        print(engine.numbers());
        break;
      case 'name': {
        print(Number(engine.nameFacility(n[0], n[1], text)));
        const name = engine.facilityName(n[0], n[1]);
        print(name ? [name.label, Number(name.named), name.text] : [0, 0, '']);
        break;
      }
      case 'team': {
        print(Number(engine.setTeam(n[0], n[1], n[2], text)));
        const stadium = engine.stadium(n[0], n[1]);
        if (stadium) {
          print(Number(stadium.waits));
          for (const { free, name } of stadium.teams) print(Number(free), name);
        }
        break;
      }
      case 'reopen': {
        engine.openGame(engine.saveGame(), 1);
        break;
      }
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
  return { lines, city: base64(city), state: base64(state) };
}

/** In the page: how long a turn and the animations take, as text for each name. */
async function measure() {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const engine = await Engine.load('/wasm');
  engine.decodeGraphics(await bytes('/graphics'));
  engine.deriveGraphics();
  const times = {};
  const ms = (value) => `${value.toFixed(2)} ms`;
  const time = (run) => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  const note = (name, samples) => {
    samples.sort((a, b) => a - b);
    times[name] = `median ${ms(samples[samples.length >> 1])}, worst ${ms(samples.at(-1))} (${samples.length} times)`;
  };
  engine.openCity(await bytes('/test'), 1);
  const animation = await bytes('/animation');
  const before = engine.memoryBytes;
  const batches = [];
  for (let at = 0, all = 1; at < all; at += 4) batches.push(time(() => (all = engine.decodeAnimations(animation, at, 4))));
  note('decode 4 animations', batches);
  times['memory for the animations'] = `${((engine.memoryBytes - before) / 2 ** 20).toFixed(1)} MiB`;

  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const context = canvas.getContext('2d');
  const REGION = 256;

  for (const [view, zoom] of [[2, 1], [1, 0.5]]) {
    note(`view ${view}: open`, [time(() => engine.openView(view))]);
    note(`view ${view}: turn`, Array.from({ length: 8 }, (_, at) => time(() => engine.turn(at < 4))));
    const { width, height } = engine.viewSize(view);
    [canvas.width, canvas.height] = [width, height];
    engine.syncView(view, REGION);

    // as after a turn: the regions that the screen shows, at most 3 by 4
    const { x: denseX, y: denseY } = engine.cityCenter();
    const [[left, top]] = engine.tileCorners(denseX, denseY);
    const [column, row] = [Math.floor((left * zoom) / REGION) - 1, Math.floor((top * zoom) / REGION) - 1];
    const regions = Array.from({ length: 12 }, (_, at) => [(column + (at % 3)) * REGION, (row + Math.floor(at / 3)) * REGION]);
    const paintAll = () => regions.forEach(([x, y]) => context.putImageData(engine.paint(view, x, y, REGION, REGION), x, y));
    note(`view ${view}: paint 12 regions of 256 pixels, the first time`, [time(paintAll)]);
    note(`view ${view}: paint 12 regions of 256 pixels, later`, Array.from({ length: 20 }, () => time(paintAll)));

    // the densest place, a coast, and the middle of the map
    const center = engine.cityCenter();
    const window = { width: 393, height: 736 };
    const places = [];
    for (let y = 0; y + window.height <= height; y += 184) {
      for (let x = 0; x + window.width <= width; x += 196) places.push({ x, y, ...window });
    }
    const covered = (place) => engine.animated(view, REGION, place).reduce((sum, area) => sum + area.width * area.height, 0);
    note(`view ${view}: list of the animated areas, the first`, [time(() => engine.animated(view, REGION, places[0]))]);
    note(`view ${view}: list of the animated areas, later`, places.map((place) => time(() => engine.animated(view, REGION, place))));
    const byArea = places.map((place) => [covered(place), place]).sort((a, b) => a[0] - b[0]);
    const [cx, cy] = engine.tileCorners(center.x, center.y).reduce(([x, y], corner) => [x + (corner[0] / 4) * zoom, y + (corner[1] / 4) * zoom], [0, 0]);
    const at = (value, size, most) => Math.round(Math.min(Math.max(value - size / 2, 0), most - size));
    const wanted = {
      center: { x: at(cx, window.width, width), y: at(cy, window.height, height), ...window },
      median: byArea[byArea.length >> 1][1],
      most: byArea.at(-1)[1],
    };

    for (const [name, place] of Object.entries(wanted)) {
      const areas = engine.animated(view, REGION, place);
      const share = Math.round((covered(place) / (window.width * window.height)) * 100);
      const [first, whole, single] = [[], [], []];

      for (let frame = 0; frame < 80; frame++) {
        const start = performance.now();
        for (const area of areas) {
          single.push(
            time(() => context.putImageData(engine.paint(view, area.x, area.y, area.width, area.height, frame), area.x, area.y)),
          );
        }
        (frame < 8 ? first : whole).push(performance.now() - start);
        if (frame % 8 === 7) await new Promise(requestAnimationFrame);
      }

      const text = `view ${view}, ${name} (${areas.length} areas, ${share}% of the screen)`;
      note(`${text}: the first 8 frames`, first);
      note(`${text}: a frame`, whole);
      note(`${text}: an area`, single.slice(areas.length * 8));
    }

    times[`view ${view}: memory of the module after it`] = `${(engine.memoryBytes / 2 ** 20).toFixed(1)} MiB`;
    engine.closeView(view);
  }

  return times;
}

main();
