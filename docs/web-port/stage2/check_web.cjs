// Runs the engine of web/dist in headless Chrome and compares it with the
// native output of simulate_city, which makes the same calls.
//
// node check_web.cjs <web/dist> <simulate|page> [<city file> <days> <speed> <native city> <native log>]
//
// simulate: the same days as the native tool; the saved cities and the status
// lines must match, and the regions that the page keeps must match a new paint.
// page: opens index.html, presses its buttons, and reads its status line.
const { chromium } = require('playwright');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const [dist, mode, cityFile, days, speed, nativeCity, nativeLog] = process.argv.slice(2);
const web = path.join(__dirname, '../../../web');
const engine = require(path.join(web, 'node_modules/esbuild')).buildSync({
  entryPoints: [path.join(web, 'src/engine.ts')],
  bundle: true,
  format: 'esm',
  write: false,
}).outputFiles[0].contents;
const extra = { '/blank.html': '<!doctype html><link rel="icon" href="data:,">', '/engine.js': engine };
if (cityFile) extra['/city'] = fs.readFileSync(cityFile);

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!extra[url] && !fs.existsSync(file)) return response.writeHead(404).end();
  const type = TYPES[path.extname(url === '/' ? file : url)] ?? 'application/octet-stream';
  response.writeHead(200, { 'content-type': type }).end(extra[url] ?? fs.readFileSync(file));
});

// runs in the page
async function simulate({ days, speed }) {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const engine = await Engine.load('/sc2k_web.wasm');
  const memory = { start: engine.memoryBytes };
  engine.decodeGraphics(await bytes('/graphics.bin'));
  engine.deriveGraphics();
  engine.openCity(await bytes('/city'), 1);
  engine.setSpeed(speed);
  memory.city = engine.memoryBytes;

  const LARGE = 2;
  const timed = (run) => {
    const start = performance.now();
    const result = run();
    return [performance.now() - start, result];
  };
  const [open] = timed(() => engine.openView(LARGE));
  const { width, height } = engine.viewSize(LARGE);
  const paintAll = (edge, keep) => {
    let count = 0;
    for (let row = 0; row * edge < height; row++) {
      for (let column = 0; column * edge < width; column++, count++) {
        const image = engine.paint(LARGE, column * edge, row * edge, edge, edge);
        keep?.(`${column},${row}`, image);
      }
    }
    return count;
  };
  const kept = new Map();
  const keep = (key, image) => kept.set(key, new Uint32Array(image.data.slice().buffer));
  paintAll(256, keep);
  const paint = [256, 512].map((edge) => {
    paintAll(edge);
    let last = performance.now();
    let worst = 0;
    const [time, count] = timed(() =>
      paintAll(edge, () => {
        const now = performance.now();
        worst = Math.max(worst, now - last);
        last = now;
      }),
    );
    return { mean: time / count, worst };
  });
  memory.painted = engine.memoryBytes;

  const line = (status) => Object.values(status).join(' ');
  const lines = [line(engine.status())];
  const first = engine.status().ageInDays;
  const batches = { month: [], year: [] };
  let [now, age, month, year, worst, answers, disasterTicks, calls] = [0, first, 0, 0, 0, 0, 0, 0];
  let [syncs, syncTime, dirty256, dirty512, repaint] = [0, 0, 0, 0, 0];

  while (age < first + days) {
    now += 200;
    const [time] = timed(() => engine.advance(200, now));
    calls++;
    month += time;
    year += time;
    worst = Math.max(worst, time);
    while (engine.status().question) {
      engine.answer(false);
      answers++;
    }
    const status = engine.status();
    const before = age;
    age = status.ageInDays;
    disasterTicks += status.disasterTicks;

    if (Math.floor(age / 25) !== Math.floor(before / 25)) {
      batches.month.push(month);
      month = 0;
      const [time, regions] = timed(() => engine.syncView(LARGE, 256));
      syncs++;
      syncTime += time;
      dirty256 += regions.length;
      dirty512 += new Set(regions.map(([column, row]) => `${column >> 1},${row >> 1}`)).size;
      const [paintTime] = timed(() => {
        for (const [column, row] of regions) keep(`${column},${row}`, engine.paint(LARGE, column * 256, row * 256, 256, 256));
      });
      repaint += paintTime;
    }
    if (Math.floor(age / 300) !== Math.floor(before / 300)) {
      batches.year.push(year);
      year = 0;
      lines.push(line(status));
    }
  }

  // take the last days, then compare with a view that has no past
  for (const [column, row] of engine.syncView(LARGE, 256)) keep(`${column},${row}`, engine.paint(LARGE, column * 256, row * 256, 256, 256));
  engine.closeView(LARGE);
  engine.openView(LARGE);
  let different = 0;
  paintAll(256, (key, image) => {
    const now = new Uint32Array(image.data.slice().buffer);
    if (!now.every((pixel, at) => pixel === kept.get(key)[at])) different++;
  });
  memory.end = engine.memoryBytes;

  const tile = engine.tileAt(width / 2, height / 2);
  const corners = engine.tileCorners(tile.x, tile.y);
  const center = [(corners[1][0] + corners[3][0]) / 2, (corners[1][1] + corners[3][1]) / 2];
  const picked = engine.tileAt(...center);
  let text = '';
  for (const byte of engine.saveCity()) text += String.fromCharCode(byte);
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const total = batches.year.concat(year).reduce((sum, value) => sum + value, 0);

  return {
    lines,
    different,
    kept: kept.size,
    pick: { tile, picked },
    city: btoa(text),
    times: {
      calls, days: age - first, answers, disasterTicks, open, paint256: paint[0].mean, paint256Worst: paint[0].worst, paint512: paint[1].mean, paint512Worst: paint[1].worst,
      dayMean: total / (age - first), callWorst: worst, monthMean: mean(batches.month), monthWorst: Math.max(...batches.month),
      yearMean: mean(batches.year), syncMean: syncTime / syncs, repaintMean: repaint / dirty256,
      dirty256PerMonth: dirty256 / syncs, dirty512PerMonth: dirty512 / syncs,
    },
    memory,
  };
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
  const problems = [];
  page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('response', (response) => response.status() >= 400 && problems.push(`HTTP ${response.status()} ${response.url()}`));
  const base = `http://127.0.0.1:${server.address().port}`;
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
    if (!ok) problems.push(text);
  };

  if (mode === 'simulate') {
    await page.goto(`${base}/blank.html`);
    const result = await page.evaluate(simulate, { days: Number(days), speed: Number(speed) });
    const city = Buffer.from(result.city, 'base64');
    const native = fs.readFileSync(nativeCity);
    const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
    const nativeLines = fs.readFileSync(nativeLog, 'utf8').split('\n').filter((text) => text.startsWith('['));
    const plain = nativeLines.map((text) => JSON.parse(text).join(' '));
    console.log(result.lines.join('\n'));
    console.log(JSON.stringify(result.times, (_, value) => (typeof value === 'number' ? Number(value.toFixed(3)) : value)));
    console.log(JSON.stringify(result.memory));
    check(result.lines.join('\n') === plain.join('\n'), `the ${plain.length} status lines match the native ones`);
    check(city.equals(native), `saved city: ${hash(city)}, native: ${hash(native)}`);
    check(result.different === 0, `${result.kept} kept regions match a new paint`);
    const { tile, picked } = result.pick;
    check(tile.x === picked?.x && tile.y === picked?.y, `the center of tile ${tile.x},${tile.y} picks it again`);
  } else {
    await page.goto(`${base}/`);
    await page.waitForFunction(() => document.documentElement.dataset.state, null, { timeout: 60000 });
    const status = () => page.textContent('#status');
    const date = (text) => text.split(' ')[0];
    await page.waitForTimeout(200);
    const first = await status();
    await page.waitForTimeout(1500);
    check(date(await status()) === date(first), `paused: ${first}`);

    for (const label of ['遅い', '普通', '速い', '最速']) {
      const before = await status();
      await page.click(`text=${label}`);
      await page.waitForTimeout(4000);
      const after = await status();
      check(date(after) !== date(before), `${label}, 4 seconds: ${date(before)} -> ${after}`);
    }

    await page.click('text=停止');
    await page.waitForTimeout(100);
    const stopped = await status();
    await page.waitForTimeout(1500);
    check((await status()) === stopped, `paused again: ${stopped}`);
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages, no failed requests');
  process.exitCode = problems.length ? 1 : 0;
})();
