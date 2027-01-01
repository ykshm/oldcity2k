// What the checks of the screen for a mouse share: a server for web/dist, a page in headless Chrome,
// and places on the map of the sample city.
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const near = (one, other, most) => Math.abs(one - other) <= most;
const GROUPS = [
  ['撤去', [0, 1, 2, 3, 4]],
  ['自然', [12, 13]],
  ['出動', [-1, -2, -3]],
  ['電気', [36, 38, 39, 40, 41, 42, 43, 44, 45, 46]],
  ['水道', [48, 49, 50, 51, 52]],
  ['特別', [60, 61, 62, 63, 65, 66, 67, 68]],
  ['道路', [72, 73, 74, 75, 76]],
  ['鉄道', [84, 85, 86, 87, 88]],
  ['港', [96, 97]],
  ['住宅', [108, 109]],
  ['商業', [120, 121]],
  ['工業', [132, 133]],
  ['教育', [144, 145, 146, 147]],
  ['公共', [156, 157, 158, 159]],
  ['公園', [168, 169, 170, 171, 172]],
];

/** `state.where` stands before each line. */
async function begin(dist, output) {
  fs.mkdirSync(output, { recursive: true });
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost').pathname;
    const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
    if (!fs.existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  const state = { where: '' };
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${state.where} ${text}`);
    if (!ok) problems.push(`${state.where} ${text}`);
  };

  const openPage = async (size, settings = {}, options = {}) => {
    const context = await browser.newContext({ viewport: size, acceptDownloads: true, ...options });
    await context.addInitScript((settings) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify(settings)), settings);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`${state.where} console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`${state.where} page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`${state.where} HTTP ${response.status()} ${response.url()}`));
    await page.goto(base);
    await page.waitForFunction(() => document.documentElement.dataset.state === 'ready', null, { timeout: 60000 });
    const own = {
      page,
      context,
      frames: () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))),
      key: async (key) => {
        await page.keyboard.press(key);
        await own.frames();
      },
      run: (code, value) => page.evaluate(code, value),
      box: (selector) => page.locator(selector).first().boundingBox(),
      text: (selector) => page.locator(selector).first().innerText(),
      shows: (selector) => page.locator(selector).first().isVisible(),
      /** What the player sees in front: the sheet, or a window. */
      title: () => page.evaluate(() => (document.querySelector('#sheet.open h2') ?? document.querySelector('.window.front h2'))?.textContent ?? ''),
      /** The titles of the open windows, the front one first. */
      windows: () => page.evaluate(() => [...document.querySelectorAll('.window')].sort((one, other) => other.style.zIndex - one.style.zIndex).map((part) => part.querySelector('h2').textContent)),
      funds: () => page.evaluate(() => window.oldcity2k.engine.status().funds),
      tool: () => page.evaluate(() => window.oldcity2k.builder.tool?.tool ?? null),
      toast: () => page.evaluate(() => (document.querySelector('#toast').classList.contains('on') ? document.querySelector('#toast').textContent : '')),
      eye: () => page.evaluate(() => [window.oldcity2k.camera.x, window.oldcity2k.camera.y, window.oldcity2k.camera.zoom]),
      still: () => page.waitForFunction(() => !window.oldcity2k.camera.moving),
      /** The cost that the board beside the mouse shows. */
      tag: async () => {
        await own.frames();
        return page.evaluate(() => {
          const tag = document.querySelector('#tag');
          const { left, top } = tag.getBoundingClientRect();
          return tag.hidden ? null : { text: tag.innerText, cost: Number(/\$([\d,]+)/.exec(tag.innerText)?.[1].replaceAll(',', '') ?? NaN), no: tag.classList.contains('no'), left, top };
        });
      },
      pick: async (tool) => {
        const [name] = GROUPS.find(([, tools]) => tools.includes(tool));
        await page.getByRole('button', { name: new RegExp(`^${{ 撤去: '撤去・整地', 出動: '緊急出動', 特別: '特別な建物', 公園: '公園・娯楽' }[name] ?? name}の一覧$`) }).click();
        await page.locator(`.fly [data-tool="${tool}"]`).click();
        await own.frames();
      },
      /** Put tiles in the middle of the map, and give their middles on the screen. */
      show: async (tiles) => {
        await page.evaluate((tiles) => {
          const { engine, camera } = window.oldcity2k;
          const middles = tiles.map(([x, y]) => engine.tileCorners(x, y).reduce((sum, corner) => [sum[0] + corner[0] / 4, sum[1] + corner[1] / 4], [0, 0]));
          camera.stop();
          camera.zoomAt(1, camera.middleX, camera.middleY);
          camera.goTo((middles[0][0] + middles.at(-1)[0]) / 2, (middles[0][1] + middles.at(-1)[1]) / 2);
        }, tiles);
        await own.still();
        await own.frames();
        return page.evaluate(
          (tiles) =>
            tiles.map(([x, y]) => {
              const { engine, camera } = window.oldcity2k;
              const middle = engine.tileCorners(x, y).reduce((sum, corner) => [sum[0] + corner[0] / 4, sum[1] + corner[1] / 4], [0, 0]);
              return camera.toScreen(...middle);
            }),
          tiles,
        );
      },
      pull: async ([from, to], release = true) => {
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
        await page.mouse.move(...to);
        const tag = await own.tag();
        if (release) await page.mouse.up();
        await own.frames();
        return tag;
      },
      menu: async (menu, entry) => {
        await page.locator('.menu-name', { hasText: menu }).click();
        await page.locator('.menu-list button').filter({ has: page.locator('span', { hasText: new RegExp(`^${entry}$`) }) }).first().click();
        await own.frames();
      },
      shot: async (name) => {
        await page.waitForFunction(() => window.oldcity2k.map.complete, null, { timeout: 20000 });
        await wait(250);
        await page.screenshot({ path: path.join(output, `pc-${name}.png`) });
      },
    };
    return own;
  };
  const sample = async (own) => {
    await own.page.getByRole('button', { name: '見本の都市で始める' }).click();
    await own.page.waitForFunction(() => window.oldcity2k.cities.current);
    await own.run(() => window.oldcity2k.engine.allowDisasters(false));
    await own.key('Space');
    await wait(300);
  };
  /** Free flat land, and the places for a bridge and a tunnel. */
  const places = (own) =>
    own.run(() => {
      const { engine } = window.oldcity2k;
      const edge = engine.status().edge;
      const tile = (x, y) => ({ x, y });
      const ready = (tool, one, other) => {
        const plan = engine.plan(tool, one, other, {});
        return plan.state === 0 || plan.reason === 0 ? plan : null;
      };
      const found = { road: null, zone: null, house: null, bridge: null, tunnel: null, state: engine.plan(72, tile(0, 0), tile(0, 0), {}).state };
      const flat = (x, y, size) => {
        const all = [];
        for (let dx = 0; dx < size; dx++) for (let dy = 0; dy < size; dy++) all.push(engine.query(x + dx, y + dy));
        return all.every(({ building, ground, zone, altitude }) => building === 0 && ground === 1 && zone === 0 && altitude === all[0].altitude);
      };
      for (let x = 8; x < edge - 16; x += 2)
        for (let y = 8; y < edge - 16; y += 2) {
          if (found.road && found.zone && found.house) break;
          if (!flat(x, y, 8)) continue;
          const key = !found.road ? 'road' : !found.zone ? 'zone' : 'house';
          if (Object.values(found).every((known) => !Array.isArray(known) || Math.hypot(known[0] - x, known[1] - y) > 9)) found[key] = [x, y];
        }
      for (let x = 4; x < edge - 20 && !(found.bridge && found.tunnel); x++)
        for (let y = 4; y < edge - 20; y++) {
          if (!found.tunnel) {
            const plan = engine.plan(74, tile(x, y), tile(x, y), {});
            const last = plan.tiles.at(-1);
            if (plan.reason === 0 && plan.cost > 0 && engine.tileAt(...engine.tileCorners(x, y).reduce((sum, corner) => [sum[0] + corner[0] / 4, sum[1] + corner[1] / 4], [0, 0]))?.x === x) found.tunnel = [x, y, plan.cost, last.x, last.y];
          }
          if (!found.bridge && engine.query(x, y).ground === 1 && engine.query(x + 1, y).ground > 1)
            for (let far = 3; far < 14; far++) {
              if (engine.query(x + far, y).ground !== 1) continue;
              const plan = engine.plan(72, tile(x, y), tile(x + far, y), {});
              if (plan.question === 1) found.bridge = [x, y, x + far, y];
              break;
            }
        }
      return found;
    });
  const finish = async () => {
    await browser.close();
    server.close();
    problems.forEach((problem) => console.log(`PROBLEM ${problem}`));
    console.log(problems.length ? 'FAIL' : 'PASS');
    process.exitCode = problems.length ? 1 : 0;
  };
  return { state, problems, check, openPage, sample, places, finish };
}

module.exports = { begin, GROUPS, near, wait };
