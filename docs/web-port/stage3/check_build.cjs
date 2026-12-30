// Makes the edits of a script with the engine of web/dist in headless Chrome,
// and compares each result and the saved city with the native build_city run.
//
// node check_build.cjs <web/dist> <city file> <script> <native city> <native log>
const { chromium } = require('playwright');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const [dist, cityFile, script, nativeCity, nativeLog] = process.argv.slice(2);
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
  '/city': ['application/octet-stream', fs.readFileSync(cityFile)],
  '/sc2k_web.wasm': ['application/wasm', fs.readFileSync(path.join(dist, 'sc2k_web.wasm'))],
  '/graphics.bin': ['application/octet-stream', fs.readFileSync(path.join(dist, 'graphics.bin'))],
};
const server = http.createServer((request, response) => {
  const file = files[new URL(request.url, 'http://localhost').pathname];
  if (!file) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': file[0] }).end(file[1]);
});

// runs in the page
async function edit(script) {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const engine = await Engine.load('/sc2k_web.wasm');
  engine.decodeGraphics(await bytes('/graphics.bin'));
  engine.deriveGraphics();
  engine.openCity(await bytes('/city'), 1);
  engine.setSpeed(1);
  const LARGE = 2;
  engine.openView(LARGE);
  const { height } = engine.viewSize(LARGE);
  engine.paint(LARGE, 0, Math.floor(height / 2), 256, 256);
  const underground = new Set(engine.tools().filter((tool) => tool.underground).map((tool) => tool.tool));

  const lines = [];
  const silent = [];
  const point = (x, y) => ({ x, y });
  const planLine = ({ options, sounds, tiles, ...plan }) =>
    [...Object.values(plan), ...options.flatMap(({ answer, cost }) => [answer, cost]), ...sounds].join(' ');
  const tilesLine = ({ tiles }) => tiles.flatMap(({ x, y, mark, reason, value }) => [x, y, mark, reason, value]).join(' ');
  const show = (plan) => lines.push(planLine(plan), tilesLine(plan));
  let now = 0;
  let [built, repainted] = [0, 0];

  for (const text of script.split('\n').filter((text) => text && !text.startsWith('#'))) {
    const [command, ...words] = text.split(' ');
    const n = words.map(Number);
    lines.push(text);

    if (command === 'build') {
      const [tool, x0, y0, x1, y1, bridge, connection, below, stairs] = n;
      const edit = [tool, point(x0, y0), point(x1, y1), { bridge, connection, underground: below === 1, stairs: stairs === 1 }];
      show(engine.plan(...edit));
      if (engine.syncView(LARGE, 256).length) throw new Error(`the plan ${text} changed the picture`);
      const done = engine.build(...edit);
      show(done);

      if (done.state === 1) {
        built++;
        const regions = engine.syncView(LARGE, 256);
        for (const [column, row] of regions) engine.paint(LARGE, column * 256, row * 256, 256, 256);
        if (regions.length) repainted++;
        else if (!underground.has(tool) && !below) silent.push(text);
      }
    } else if (command === 'undo') {
      lines.push(String(Number(engine.undo())));
      engine.syncView(LARGE, 256);
    } else if (command === 'query') {
      const { sounds, ...query } = engine.query(...n);
      lines.push([...Object.values(query), ...sounds].join(' '));
    } else if (command === 'days') {
      engine.setSpeed(4);
      const last = engine.status().ageInDays + n[0];
      while (engine.status().ageInDays < last) {
        now += 200;
        engine.advance(200, now);
        while (engine.status().question) engine.answer(false);
      }
      engine.setSpeed(1);
      lines.push(Object.values(engine.status()).join(' '));
      engine.syncView(LARGE, 256);
    }
  }

  let text = '';
  for (const byte of engine.saveCity()) text += String.fromCharCode(byte);

  // times on the first places that take the edit
  const times = {};
  const measure = (name, run, count = 200) => {
    const samples = Array.from({ length: count }, () => {
      const start = performance.now();
      run();
      return performance.now() - start;
    }).sort((a, b) => a - b);
    times[name] = { median: samples[count >> 1], worst: samples[count - 1] };
  };
  const find = (tool, dx, dy, wanted = (plan) => plan.state === 1 && plan.refused === 0) => {
    for (let y = 0; y < 128 - dy; y++) {
      for (let x = 0; x < 128 - dx; x++) {
        const edit = [tool, point(x, y), point(x + dx, y + dy)];
        if (wanted(engine.plan(...edit))) return edit;
      }
    }
    throw new Error(`no place for tool ${tool}`);
  };
  for (const [name, tool, dx, dy, wanted] of [
    ['road20', 72, 19, 0],
    ['road20 with a turn', 72, 12, 7],
    ['pipe20 with a turn', 48, 12, 7],
    ['road and bridge with a turn', 72, 24, 14, (plan) => plan.question === 1 && plan.options.length > 2],
    ['highway20 with a turn', 73, 12, 6],
    ['blocked road with a turn', 72, 12, 7, (plan) => plan.state === 0],
    ['roadBridge', 72, 12, 0, (plan) => plan.question === 1],
    ['highway20', 73, 18, 0],
    ['zone10x10', 108, 9, 9],
    ['lower10x10', 3, 9, 9, (plan) => plan.state === 1],
    ['demolish10x10', 0, 9, 9, (plan) => plan.state === 1],
    ['coalPlant', 38, 0, 0],
    ['zone128x128', 108, 127, 127, (plan) => plan.state === 1],
    ['lower128x128', 3, 127, 127, (plan) => plan.state === 1],
  ]) {
    const edit = find(tool, dx, dy, wanted);
    measure(`plan ${name}`, () => engine.plan(...edit));
    if (name.includes('ridge') || name.startsWith('blocked')) continue;
    const samples = Array.from({ length: 50 }, () => {
      const start = performance.now();
      const done = engine.build(...edit);
      const time = performance.now() - start;
      if (done.state === 1) engine.undo();
      return time;
    }).sort((a, b) => a - b);
    times[`build ${name}`] = { median: samples[25], worst: samples[49] };
  }
  measure('query', () => engine.query(64, 64), 1000);
  measure('tools', () => engine.tools());

  return { lines, city: btoa(text), built, repainted, silent, times, memory: engine.memoryBytes };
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
  const result = await page.evaluate(edit, fs.readFileSync(script, 'utf8'));
  const native = fs.readFileSync(nativeLog, 'utf8').trimEnd().split('\n');
  const first = result.lines.findIndex((line, at) => line !== native[at]);
  if (first >= 0) console.log(`line ${first + 1}\n  web    ${result.lines[first]}\n  native ${native[first]}`);
  check(first < 0 && result.lines.length === native.length, `${native.length} lines of results match the native ones`);
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const [city, expected] = [Buffer.from(result.city, 'base64'), fs.readFileSync(nativeCity)];
  check(city.equals(expected), `saved city: ${hash(city)}, native: ${hash(expected)}`);
  check(result.silent.length === 0, `${result.built} edits, ${result.repainted} give regions to paint; without: ${result.silent.join(', ') || 'only pipes and subways'}`);
  for (const [name, { median, worst }] of Object.entries(result.times)) {
    console.log(`     ${name}: median ${median.toFixed(2)} ms, worst ${worst.toFixed(2)} ms`);
  }
  console.log(`     memory ${(result.memory / 2 ** 20).toFixed(1)} MiB`);

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages');
  process.exitCode = problems.length ? 1 : 0;
})();
