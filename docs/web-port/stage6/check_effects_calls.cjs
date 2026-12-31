// Runs the scripts of a folder with web/src/engine.ts in Chrome, and compares
// every printed count, painted pixel and saved byte with `effects_city run`.
//
// NODE_PATH=$(npm root -g) node check_effects_calls.cjs <folder> <name>...
// Each name has the city <name>.sc2 with its <name>.sc2.state, the script
// <name>.txt, the native output <name>.log and the native city <name>-end.sc2.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '../../..');
const esbuild = require(path.join(root, 'web/node_modules/esbuild'));
const [folder, ...names] = process.argv.slice(2);

async function main() {
  const bundle = await esbuild.build({ entryPoints: [path.join(root, 'web/src/engine.ts')], bundle: true, format: 'esm', write: false });
  const dist = (name) => fs.readFileSync(path.join(root, 'web/dist', name));
  const files = {
    '/': ['text/html', Buffer.from('<!doctype html><title>check</title>')],
    '/engine.js': ['text/javascript', Buffer.from(bundle.outputFiles[0].contents)],
    '/graphics': ['application/octet-stream', dist('graphics.bin')],
    '/wasm': ['application/wasm', dist('sc2k_web.wasm')],
  };
  const server = http.createServer((request, response) => {
    const name = request.url.startsWith('/city/') && path.basename(request.url);
    const file = name ? ['application/octet-stream', fs.readFileSync(path.join(folder, name))] : files[request.url];
    response.writeHead(file ? 200 : 404, { 'content-type': file ? file[0] : 'text/plain' });
    response.end(file?.[1]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => errors.push(message.text()));
  // no picture of the tab
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);

  for (const name of names) {
    const file = path.join(folder, name);
    const before = errors.length;
    const result = await page.evaluate(play, [name, fs.readFileSync(`${file}.txt`, 'utf8')]);
    const native = fs.readFileSync(`${file}.log`, 'utf8').replace(/\n$/, '').split('\n');
    const first = native.findIndex((line, at) => line !== result.lines[at]);
    if (first >= 0 || native.length !== result.lines.length) {
      errors.push(`${name}: line ${first + 1} of ${native.length} (${result.lines.length} in Chrome)\nnative ${native[first]}\nchrome ${result.lines[first]}`);
    }
    for (const [end, bytes] of [['', result.city], ['.state', result.state]]) {
      if (!fs.readFileSync(`${file}-end.sc2${end}`).equals(Buffer.from(bytes, 'base64'))) errors.push(`${name}: the saved bytes differ${end}`);
    }
    if (errors.length === before) console.log(`ok   ${name}: ${native.length} lines`);
  }

  await browser.close();
  server.close();
  errors.forEach((error) => console.error(error));
  console.log(errors.length ? 'FAIL' : 'PASS: the pictures of the effects and the disasters, and the saved cities, are as the native ones');
  process.exitCode = errors.length ? 1 : 0;
}

/** In the page: the calls of a script, printed as `effects_city` prints them. */
async function play([name, script]) {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const engine = await Engine.load('/wasm');
  engine.decodeGraphics(await bytes('/graphics'));
  engine.deriveGraphics();
  const open = (save) => {
    if (!engine.openGame(save, 1)) throw new Error('only the plain city opened');
    for (let view = 0; view < 3; view++) engine.openView(view);
  };
  open({ city: new Uint8Array(await bytes(`/city/${name}.sc2`)), state: new Uint8Array(await bytes(`/city/${name}.sc2.state`)) });
  engine.setSpeed(1);

  const lines = [];
  const hash = (data) => {
    let value = 0x811c9dc5;
    for (let at = 0; at < data.length; at++) value = Math.imul(value ^ data[at], 0x01000193);
    return value >>> 0;
  };
  let now = 0;
  let window = [0, 0];

  for (const line of script.split('\n').filter((line) => line && !line.startsWith('#'))) {
    lines.push(`> ${line}`);
    const [command, ...words] = line.split(' ');
    const n = words.map(Number);
    const place = (at) => ({ x: n[at], y: n[at + 1] });

    switch (command) {
      case 'allow':
        engine.allowDisasters(n[0] === 1);
        break;
      case 'look': {
        const [[x, y]] = engine.tileCorners(n[0], n[1]);
        window = [(x & ~3) - 400, (y & ~3) - 600];
        break;
      }
      case 'build':
        lines.push(String(engine.build(n[0], place(1), place(3)).state));
        break;
      case 'disaster':
        lines.push(String(Number(engine.startDisaster(n[0], place(1)))));
        break;
      case 'play':
        engine.setSpeed(n[1]);
        for (let step = 0; step < n[0]; step++) {
          now += 100;
          engine.advance(100, now);
          while (engine.status().question) engine.answer(false);
          const views = [0, 1, 2];
          const counts = views.map((view) => engine.syncView(view, 64, step).length);
          for (const view of views) {
            const played = engine.effects(view, 64, now).length;
            const part = 4 >> view;
            const { data } = engine.paint(view, window[0] / part, window[1] / part, 800 / part, 1000 / part);
            counts.push(played, hash(data));
          }
          lines.push(counts.join(' '));
        }
        engine.setSpeed(1);
        break;
      case 'turn':
        engine.turn(n[0] === 1);
        break;
      case 'reopen':
        open(engine.saveGame());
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
  return { lines, city: base64(city), state: base64(state) };
}

main();
