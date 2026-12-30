// Shows the underground view of a city with the engine of web/dist in headless
// Chrome: the time to switch and to paint, the regions after an edit, and
// pictures for a person to look at.
//
// node check_underground.cjs <web/dist> <city file> <output folder>
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const [dist, cityFile, output] = process.argv.slice(2);
const web = path.join(__dirname, '../../../web');
const engine = require(path.join(web, 'node_modules/esbuild')).buildSync({
  entryPoints: [path.join(web, 'src/engine.ts')],
  bundle: true,
  format: 'esm',
  write: false,
}).outputFiles[0].contents;
const files = {
  '/blank.html': ['text/html', '<!doctype html><link rel="icon" href="data:,"><canvas></canvas>'],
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
async function show() {
  const { Engine } = await import('/engine.js');
  const bytes = async (url) => (await fetch(url)).arrayBuffer();
  const engine = await Engine.load('/sc2k_web.wasm');
  engine.decodeGraphics(await bytes('/graphics.bin'));
  engine.deriveGraphics();
  engine.openCity(await bytes('/city'), 1);
  engine.setSpeed(1);
  const LARGE = 2;
  const [PIPE, SUBWAY, STATION, PUMP] = [48, 85, 87, 49];
  const times = {};
  const measure = (name, run, count) => {
    const samples = Array.from({ length: count }, (_, at) => {
      const start = performance.now();
      run(at);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    times[name] = { mean: samples.reduce((a, b) => a + b) / count, median: samples[count >> 1], worst: samples[count - 1] };
  };
  for (const [view, name] of ['small', 'medium', 'large'].entries()) {
    measure(`open, ${name}`, () => engine.openView(view), 9);
    measure(`switch, ${name}`, (at) => engine.showUnderground(at % 2 === 0), 18);
    if (view !== LARGE) engine.closeView(view);
  }
  const { width, height } = engine.viewSize(LARGE);

  const paintAll = (edge) => {
    const cells = new Map();
    for (let row = 0; row * edge < height; row++) {
      for (let column = 0; column * edge < width; column++) {
        cells.set(`${column},${row}`, new Uint32Array(engine.paint(LARGE, column * edge, row * edge, edge, edge).data.slice().buffer));
      }
    }
    return cells;
  };
  for (const underground of [false, true]) {
    engine.showUnderground(underground);
    for (const edge of [64, 256]) {
      const columns = Math.ceil(width / edge);
      paintAll(edge);
      measure(
        `paint ${edge} x ${edge}, ${underground ? 'underground' : 'ground'}`,
        (at) => engine.paint(LARGE, (at % columns) * edge, Math.floor(at / columns) * edge, edge, edge),
        columns * Math.ceil(height / edge),
      );
    }
  }

  // edits in the underground view: the regions must make the whole picture
  const edits = [];
  const kept = paintAll(64);
  const differs = () => {
    // drops every painted tile
    engine.showUnderground(true);
    return [...paintAll(64)].filter(([key, cell]) => cell.some((pixel, at) => pixel !== kept.get(key)[at])).length;
  };
  const sync = () => {
    const regions = engine.syncView(LARGE, 64);
    for (const [column, row] of regions) {
      kept.set(`${column},${row}`, new Uint32Array(engine.paint(LARGE, column * 64, row * 64, 64, 64).data.slice().buffer));
    }
    return regions.length;
  };
  const place = (tool, dx, dy) => {
    for (let at = 128 * 40; at < 128 * 128; at++) {
      const start = { x: at % 128, y: Math.floor(at / 128) };
      const finish = { x: start.x + dx, y: start.y + dy };
      const plan = engine.plan(tool, start, finish);
      if (plan.state === 1 && plan.tiles.every((tile) => tile.mark === 1)) return [start, finish];
    }
    throw new Error(`no place for tool ${tool}`);
  };
  const [first, last] = place(PIPE, 7, 4);
  for (const [name, tool, find, answers] of [
    ['pipe', PIPE, () => [first, last]],
    ['bulldozer', 0, () => [first, last], { underground: true }],
    ['subway', SUBWAY, () => place(SUBWAY, 7, 4)],
    ['subway station', STATION, () => place(STATION, 0, 0)],
    ['pump', PUMP, () => place(PUMP, 0, 0)],
  ]) {
    const [start, finish] = find();
    const { state, cost } = engine.build(tool, start, finish, answers);
    edits.push(`${name}: state ${state}, $${cost}, ${sync()} regions, ${differs()} differ`);
  }
  engine.setSpeed(4);
  for (let now = 200; now <= 10_000; now += 200) engine.advance(200, now);
  engine.setSpeed(1);
  edits.push(`50 days: ${sync()} regions, ${differs()} differ`);

  // pictures: the densest place, then pipes and subways of the script with some tile outlines
  const canvas = document.querySelector('canvas');
  const context = canvas.getContext('2d');
  const picture = (middle, w, h, outlines) => {
    const [x, y] = engine.tileCorners(middle.x, middle.y)[0].map((value, axis) => Math.round(value - [w, h][axis] / 2));
    canvas.width = w;
    canvas.height = h;
    context.putImageData(engine.paint(LARGE, x, y, w, h), 0, 0);
    context.strokeStyle = '#d00';
    for (const tile of outlines) {
      context.beginPath();
      for (const [cx, cy] of engine.tileCorners(tile.x, tile.y)) context.lineTo(cx - x, cy - y);
      context.closePath();
      context.stroke();
    }
    return canvas.toDataURL('image/png').split(',')[1];
  };
  const pictures = {};
  const center = engine.cityCenter();
  let wet;
  for (let at = 128 * 20; at < 128 * 108 && !wet; at++) {
    const { ground, altitude, isDepth } = engine.query(at >> 7, at % 128);
    if ((ground === 2 || ground === 3) && isDepth && altitude > 100) wet = { x: at >> 7, y: at % 128 };
  }
  for (const [name, underground] of [['ground', false], ['underground', true]]) {
    engine.showUnderground(underground);
    pictures[`under-center-${name}`] = picture(center, 760, 560, []);
    pictures[`under-lines-${name}`] = picture({ x: 68, y: 42 }, 760, 560, [{ x: 64, y: 46 }]);
    pictures[`under-water-${name}`] = picture(wet, 500, 400, [-4, 0, 4].map((step) => ({ x: wet.x + step, y: wet.y })));
  }
  return { times, edits, pictures, memory: engine.memoryBytes };
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const problems = [];
  page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  await page.goto(`http://127.0.0.1:${server.address().port}/blank.html`);
  const result = await page.evaluate(show);

  for (const edit of result.edits) {
    const ok = !/state [02]/.test(edit) && / [1-9]\d* regions, 0 differ/.test(edit);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${edit}`);
    if (!ok) problems.push(edit);
  }
  for (const [name, { mean, median, worst }] of Object.entries(result.times)) {
    console.log(`     ${name}: mean ${mean.toFixed(2)} ms, median ${median.toFixed(2)} ms, worst ${worst.toFixed(2)} ms`);
  }
  console.log(`     memory ${(result.memory / 2 ** 20).toFixed(1)} MiB`);
  for (const [name, data] of Object.entries(result.pictures)) fs.writeFileSync(path.join(output, `${name}.png`), data, 'base64');

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages');
  process.exitCode = problems.length ? 1 : 0;
})();
