// The screen for a mouse, on the page of web/dist in headless Chrome with a mouse and a
// keyboard. Refer to ../pc.md.
//
// node check_pc.cjs <web/dist> <output folder for the screenshots>
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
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
const PAGES = ['予算', '条例', '公債', '人口', '産業', 'グラフ', '地図', '隣の街'];

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };

  const openPage = async (size, settings = {}, options = {}) => {
    const context = await browser.newContext({ viewport: size, acceptDownloads: true, ...options });
    await context.addInitScript((settings) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify(settings)), settings);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`${where} console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`${where} page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`${where} HTTP ${response.status()} ${response.url()}`));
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
      title: () => page.evaluate(() => (document.querySelector('#sheet').classList.contains('open') ? document.querySelector('#sheet h2').textContent : '')),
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
        await page.locator('.menu-list button').filter({ has: page.locator('span', { hasText: new RegExp(`^${entry}$`) }) }).click();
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

  try {
    for (const [size, font] of [
      [{ width: 1280, height: 800 }, 'smooth'],
      [{ width: 1920, height: 1080 }, 'pixel'],
    ]) {
      const name = `${size.width}x${size.height}`;
      where = name;
      const own = await openPage(size, { font });
      const { page, key, run, box, text, title, funds, tool, tag, pull, show, pick, menu, shot, frames, toast, eye, still } = own;
      const first = size.width === 1280;
      if (first) await shot(`${name}-start`);
      await sample(own);

      // ---- the places of the bars ----
      const [top, left, bottom] = [await box('#menubar'), await box('#column'), await box('#statusbar')];
      check(top.x === 0 && top.y === 0 && top.width === size.width && top.height === 32, 'the bar on top');
      check(left.x === 0 && left.y === 32 && left.width === 180 && left.height === size.height - 64, 'the tools at the left');
      check(bottom.y === size.height - 32 && bottom.width === size.width, 'the bar below');
      const camera = await run(() => (({ shownWidth, shownHeight, middleX, middleY }) => ({ shownWidth, shownHeight, middleX, middleY }))(window.oldcity2k.camera));
      check(camera.shownWidth === size.width - 180 && camera.shownHeight === size.height - 64 && camera.middleX === 180 + (size.width - 180) / 2 && camera.middleY === size.height / 2, 'the part of the map that shows');
      const scrolls = await run(() => document.querySelector('#column').scrollHeight - document.querySelector('#column').clientHeight);
      check(scrolls <= 0, `the tools need no scrolling (${scrolls})`);
      for (const part of ['#bar', '#tools', '#zoom', '#turn', '#dock', '#menu']) check(!(await own.shows(part)), `${part} of the phone is away`);
      check((await run(() => [...document.querySelectorAll('.menu-name')].map((part) => part.textContent).join())) === 'ファイル,速さ,設定,表示,災害,窓,知らせ,ヘルプ', 'the eight menus');
      check((await text('.city-name')) === '見本の都市' && /^人口 [\d,]+$/.test(await text('#menubar > span:nth-of-type(2)')) && /年\d+月\d+日$/.test(await text('.date')) && /^\$/.test(await text('#menubar .funds')), 'the name, the people, the date and the funds');
      await shot(`${name}-city`);

      // ---- all tools ----
      let [chosen, refused] = [0, 0];
      const known = new Map((await run(() => window.oldcity2k.engine.tools().map(({ tool, available }) => [tool, available]))) ?? []);
      for (const [at, [label, tools]] of GROUPS.entries()) {
        const cell = page.locator('.cell.group').nth(at);
        check((await cell.locator('> span').last().innerText()) === label, `category ${at + 1} is ${label}`);
        for (const number of tools) {
          await key('Escape');
          await cell.click({ button: 'right' });
          const row = page.locator(`.fly [data-tool="${number}"]`);
          await row.click({ force: true });
          await frames();
          if (number < 0) check((await tool()) === null && (await toast()) === '災害の間だけ使えます', `unit ${number} waits for a disaster`);
          else if (known.get(number)) {
            chosen++;
            if ((await tool()) !== number) check(false, `the list gives tool ${number}`);
          } else {
            refused++;
            check((await tool()) === null && (await toast()).includes('使えます'), `tool ${number} tells why it is missing: ${await toast()}`);
          }
          await key('Escape');
          await key('Escape');
        }
      }
      check(chosen + refused === 61, `${chosen} tools from the lists, ${refused} missing`);
      await page.locator('.cell.flat', { hasText: '看板' }).click();
      check((await tool()) === -10, 'the sign');
      const road = page.locator('.cell.group').nth(6);
      await pick(76);
      await key('Escape');
      await road.click();
      check((await tool()) === 76, 'a category gives its last tool');
      const roadBox = await road.boundingBox();
      await page.mouse.move(roadBox.x + 20, roadBox.y + 20);
      await page.mouse.down();
      await wait(500);
      check(await own.shows('.fly'), 'a long press opens the list');
      await page.mouse.up();
      await frames();
      check((await own.shows('.fly')) && (await tool()) === 76, 'the list stays, and the press takes no tool');
      await page.locator('.fly [data-tool="73"]').hover();
      await wait(600);
      const board = await text('#tip');
      check(/高速道路/.test(board) && /費用/.test(board) && /・|です/.test(board), 'the board about the tool of a row');
      await shot(`${name}-list`);
      await page.locator('.fly [data-tool="72"]').click();
      check((await tool()) === 72, 'a row after a long press');
      await key(']');
      check((await tool()) === 73, '] takes the next tool');
      await key('[');
      check((await tool()) === 72, '[ takes the tool before');

      // ---- building ----
      const land = await places(own);
      for (const part of ['road', 'zone', 'house', 'bridge', 'tunnel']) check(Array.isArray(land[part]), `a place for the ${part}: ${land[part]}`);
      const build = async (what, tiles, number, shotName) => {
        await pick(number);
        const at = await show(tiles);
        const before = await funds();
        const shown = await pull([at[0], at.at(-1)], !shotName);
        if (shotName) {
          await shot(shotName);
          await page.mouse.up();
          await frames();
        }
        const paid = before - (await funds());
        check(shown && !shown.no && shown.cost > 0 && paid === shown.cost, `${what}: shows ${shown?.text.replace(/\n/g, ' | ')}, and the city pays $${paid}`);
        const status = await text('#statusbar .now');
        check(status.length > 0, `${what}: the bar below tells ${status.replace(/\n/g, ' ')}`);
        return before;
      };
      const [rx, ry] = land.road;
      const roadBefore = await build('a road', [[rx, ry], [rx + 6, ry]], 72, `${name}-road`);
      check((await run(([x, y]) => window.oldcity2k.engine.query(x + 3, y).building, [rx, ry])) >= 29, 'the road is there');
      check((await tool()) === 72, 'the tool stays');
      check(!(await page.locator('#statusbar .undo').isDisabled()), 'the button to undo works');
      await page.keyboard.press('Control+z');
      await frames();
      check((await funds()) === roadBefore && (await run(([x, y]) => window.oldcity2k.engine.query(x + 3, y).building, [rx, ry])) === 0, 'Ctrl + Z takes the road back');
      check(await page.locator('#statusbar .undo').isDisabled(), 'the button to undo is off then');
      await key('Control+z');
      check((await toast()) === '戻せるものがありません', 'a second Ctrl + Z tells it');
      await build('a road again', [[rx, ry], [rx + 6, ry]], 72);
      await page.locator('#statusbar .undo').click();
      await frames();
      check((await funds()) === roadBefore, 'the button takes it back, too');

      const taken = async (label, cancel) => {
        const at = await show([[rx, ry], [rx + 6, ry]]);
        const before = await funds();
        await pull(at, false);
        await cancel();
        await frames();
        check((await run(() => window.oldcity2k.builder.plan)) === null, `${label} takes the pull back`);
        await page.mouse.up();
        await frames();
        check((await funds()) === before && (await tool()) === 72, `${label}: nothing is built, and the tool stays`);
      };
      await pick(72);
      await taken('Esc', () => page.keyboard.press('Escape'));
      await taken('the right button', async () => {
        await page.mouse.down({ button: 'right' });
        await page.mouse.up({ button: 'right' });
      });
      const at = await show([[rx, ry]]);
      await page.mouse.click(...at[0], { button: 'right' });
      await frames();
      check((await tool()) === null, 'a click of the right button puts the tool away');
      await pick(72);
      await key('Escape');
      check((await tool()) === null, 'Esc puts the tool away');

      const [zx, zy] = land.zone;
      await build('a zone', [[zx, zy], [zx + 4, zy + 3]], 108, first ? `${name}-zone` : '');
      check((await run(([x, y]) => window.oldcity2k.engine.query(x + 4, y + 3).zone, [zx, zy])) === 1, 'the zone is there');
      const [hx, hy] = land.house;
      await pick(156);
      const [house] = await show([[hx + 2, hy + 2]]);
      await page.mouse.move(...house);
      const hovered = await tag();
      const beforeHouse = await funds();
      await page.mouse.click(...house);
      await frames();
      check(hovered?.cost > 0 && beforeHouse - (await funds()) === hovered.cost, `a building: shows ${hovered?.text.replace(/\n/g, ' | ')} before the press, and the city pays $${beforeHouse - (await funds())}`);
      check((await run(([x, y]) => window.oldcity2k.engine.query(x + 2, y + 2).building, [hx, hy])) === 210, 'the police station is there');
      check((await tag()) === null, 'no board where it just came');
      await page.mouse.move(house[0] + 20, house[1] + 10);
      const no = await tag();
      check(no?.no === true, `a place that does not work is red: ${no?.text.replace(/\n/g, ' | ')}`);
      const beforeNo = await funds();
      await page.mouse.click(house[0] + 20, house[1] + 10);
      await frames();
      check((await funds()) === beforeNo && (await toast()).length > 0, `the press tells why: ${await toast()}`);
      if (first) await shot(`${name}-refused`);
      await key('Escape');
      await page.mouse.click(...house, { button: 'middle' });
      await frames();
      check((await tool()) === 156, 'the middle button takes the same tool');
      const shift = await show([[hx + 2, hy + 2]]);
      await page.keyboard.down('Shift');
      await page.mouse.click(...shift[0]);
      await page.keyboard.up('Shift');
      await frames();
      check((await title()) === '警察署' && (await tool()) === 156, 'Shift and a click ask, and the tool stays');
      await key('Escape');
      await key('Escape');
      check((await tool()) === null && (await title()) === '', 'Esc: first the tool, then the window');

      // ---- a bridge, a tunnel, and what lies under the ground ----
      const [bx, by, cx, cy] = land.bridge;
      await pick(72);
      const bridge = await show([[bx, by], [cx, cy]]);
      const beforeBridge = await funds();
      const bridgeTag = await pull(bridge);
      check((await title()) === '橋の種類', `a bridge asks: ${bridgeTag?.text.replace(/\n/g, ' | ')}`);
      await shot(`${name}-bridge`);
      await key('Escape');
      check((await title()) === '' && (await funds()) === beforeBridge && (await run(() => window.oldcity2k.builder.plan)) === null, 'Esc takes the bridge back');
      await pull(bridge);
      const choice = page.locator('.choice:not(:disabled)').first();
      const price = Number((await choice.locator('output').innerText()).replace(/[$,]/g, ''));
      await choice.click();
      await frames();
      check((await title()) === '' && beforeBridge - (await funds()) === price, `the bridge costs what its line shows: $${price}`);
      const border = await run(() => {
        const { engine } = window.oldcity2k;
        for (let y = 10; y < engine.status().edge - 10; y++) {
          const plan = engine.plan(72, { x: 3, y }, { x: 0, y }, {});
          if (plan.question === 2) return [y, plan.options.find(({ answer }) => answer === 1).cost];
        }
        return null;
      });
      check(border !== null, `a place at the border: ${border}`);
      const out = await show([[3, border[0]], [0, border[0]]]);
      const beforeOut = await funds();
      await pull(out);
      check((await title()) === '隣の街へつなぐ', 'a road to the border asks');
      await page.locator('.choice[data-answer="1"]').click();
      await frames();
      check(beforeOut - (await funds()) === border[1], `the way to the next city costs $${border[1]}`);
      const [tx, ty, tunnelCost] = land.tunnel;
      await pick(74);
      const [hill] = await show([[tx, ty]]);
      const beforeTunnel = await funds();
      await page.mouse.move(...hill);
      await frames();
      await page.mouse.click(...hill);
      await frames();
      check((await title()) === 'トンネルを掘る', 'a tunnel asks');
      await shot(`${name}-tunnel`);
      await page.getByRole('button', { name: 'やめる', exact: true }).click();
      await frames();
      check((await funds()) === beforeTunnel, 'the tunnel can be left');
      await page.mouse.click(...hill);
      await page.getByRole('button', { name: '掘る', exact: true }).click();
      await frames();
      check(beforeTunnel - (await funds()) === tunnelCost, `the tunnel costs $${tunnelCost}`);
      await build('a pipe', [[zx, zy + 5], [zx + 5, zy + 5]], 48, first ? `${name}-pipe` : '');
      check(await run(() => window.oldcity2k.builder.underground), 'a pipe shows the underground');
      await key('Escape');
      check(await run(() => window.oldcity2k.builder.underground), 'the view stays without the tool');
      await key('x');
      check((await tool()) === 0 && (await run(() => window.oldcity2k.builder.underground)), 'X takes the bulldozer under the ground');
      await build('the bulldozer under the ground', [[zx, zy + 5], [zx + 5, zy + 5]], 0);
      await key('Escape');
      await build('a subway', [[zx, zy + 6], [zx + 3, zy + 6]], 85);
      await key('v');
      check(!(await run(() => window.oldcity2k.builder.underground)), 'V shows the ground');
      await key('Escape');

      // ---- the sign ----
      await page.locator('.cell.flat', { hasText: '看板' }).click();
      const [post] = await show([[zx + 6, zy + 6]]);
      await page.mouse.click(...post);
      await page.locator('#sheet input').fill('広場 wasd');
      const typed = await eye();
      await page.keyboard.type('sdx');
      await frames();
      check((await eye()).join() === typed.join() && (await tool()) === -10, 'the keys write, and do nothing else');
      await page.keyboard.press('Enter');
      await frames();
      check((await run(([x, y]) => window.oldcity2k.engine.signAt(x, y).text, [zx + 6, zy + 6])) === '広場 wasdsdx', 'the sign has its text');
      await key('Escape');

      // ---- the map with the mouse ----
      const middle = [180 + (size.width - 180) / 2, size.height / 2];
      const drag = async (button, before = async () => undefined, after = async () => undefined) => {
        const from = await eye();
        await page.mouse.move(...middle);
        await before();
        await page.mouse.down({ button });
        await page.mouse.move(middle[0] - 60, middle[1] + 20, { steps: 3 });
        await page.mouse.up({ button });
        await after();
        await frames();
        const to = await eye();
        return [(to[0] - from[0]) * to[2], (to[1] - from[1]) * to[2]];
      };
      const moved = ([x, y]) => near(x, 60, 1) && near(y, -20, 1);
      await show([[zx, zy]]);
      await key('Escape');
      check(moved(await drag('left')), 'the left button moves the map without a tool');
      await pick(72);
      for (const button of ['right', 'middle']) {
        check(moved(await drag(button)), `the ${button} button moves the map`);
        check((await tool()) === 72, `the tool stays after the ${button} button`);
      }
      const speed = await run(() => window.oldcity2k.engine.status().speed);
      check(moved(await drag('left', () => page.keyboard.down('Space'), () => page.keyboard.up('Space'))), 'Space and the left button move the map');
      check((await run(() => window.oldcity2k.engine.status().speed)) === speed, 'then Space does not change the speed');
      await key('Escape');

      await run(() => window.oldcity2k.camera.zoomAt(1, 0, 0));
      await page.mouse.move(middle[0] + 200, middle[1] - 100);
      const city = () => run(([x, y]) => window.oldcity2k.camera.toCity(x, y), [middle[0] + 200, middle[1] - 100]);
      const kept = await city();
      const steps = [];
      for (const way of [-100, -100, -100, 100, 100, 100, 100, 100]) {
        await page.mouse.wheel(0, way);
        await wait(60);
        await still();
        steps.push((await eye())[2]);
        // at the smallest zoom the land stays in the window
        if (steps.length === 3) {
          const now = await city();
          check(near(now[0], kept[0], 1) && near(now[1], kept[1], 1), 'the wheel keeps the place under the mouse');
        }
      }
      check(steps.slice(0, 3).join() === '2,3,4' && steps.slice(3, 7).join() === '3,2,1,0.5' && steps[7] < 0.5, `one notch is one step: ${steps.map((step) => step.toFixed(2)).join()}`);
      await key('0');
      check((await eye())[2] === 1 && (await text('#statusbar .zoom')) === '100%', '0 goes to 100%');

      // ---- the keys ----
      const core = await run(() => (({ x, y }) => [x, y])(window.oldcity2k.engine.cityCenter()));
      for (const [code, x, y] of [['w', 0, -1], ['ArrowUp', 0, -1], ['a', -1, 0], ['ArrowLeft', -1, 0], ['s', 0, 1], ['ArrowDown', 0, 1], ['d', 1, 0], ['ArrowRight', 1, 0]]) {
        await show([core]);
        const from = await eye();
        await page.keyboard.down(code);
        await wait(150);
        await page.keyboard.up(code);
        await frames();
        const to = await eye();
        check(Math.sign(Math.round(to[0] - from[0])) === x && Math.sign(Math.round(to[1] - from[1])) === y, `${code} moves the map`);
      }
      const way = async (keys) => {
        await show([core]);
        const from = await eye();
        for (const one of keys) await page.keyboard.down(one);
        await wait(300);
        for (const one of keys) await page.keyboard.up(one);
        await frames();
        return (await eye())[0] - from[0];
      };
      const [slow, quick] = [await way(['d']), await way(['Shift', 'd'])];
      check(quick > slow * 1.8, `Shift moves it faster (${Math.round(slow)}, ${Math.round(quick)})`);
      for (const [one, zoom] of [['e', 2], ['q', 1], ['+', 2], ['-', 1]]) {
        await key(one);
        await still();
        check((await eye())[2] === zoom, `${one} changes the zoom`);
      }
      await key('.');
      check((await run(() => window.oldcity2k.engine.status().rotation)) !== 0 && /90度/.test(await text('#statusbar')), `. turns the map: ${(await text('#statusbar > span:nth-last-child(2)')).trim()}`);
      check((await text('#statusbar > span:nth-last-child(2)')).trim() === '右に90度', 'the bar below tells the direction');
      await key(',');
      check((await run(() => window.oldcity2k.engine.status().rotation)) === 0, ', turns it back');
      await key('u');
      check(await run(() => window.oldcity2k.builder.underground), 'U shows the underground');
      await key('u');
      check(!(await run(() => window.oldcity2k.builder.underground)), 'U shows the ground again');
      for (const [one, value] of [['1', 2], ['2', 3], ['3', 4], ['4', 5], ['Space', 1], ['Space', 5], ['Space', 1]]) {
        await key(one);
        check((await run(() => window.oldcity2k.engine.status().speed)) === value, `${one} sets speed ${value}`);
      }
      await key('x');
      check((await tool()) === 0, 'X takes the bulldozer');
      await key('z');
      check((await tool()) === null && (await text('#statusbar .now')).includes('問い合わせ'), 'Z asks');
      const [police] = await show([[hx + 2, hy + 2]]);
      await page.mouse.click(...police);
      await frames();
      check((await title()) === '警察署', 'a click asks then');
      await shot(`${name}-query`);
      await key('Escape');
      await key('Escape');
      await key('c');
      const aim = [middle[0] + 150, middle[1] + 90];
      const target = await run(([x, y]) => window.oldcity2k.engine.tileAt(...window.oldcity2k.camera.toCity(x, y)), aim);
      await page.mouse.click(...aim);
      await still();
      const center = await run(() => window.oldcity2k.engine.tileAt(window.oldcity2k.camera.x, window.oldcity2k.camera.y));
      check(near(center.x, target.x, 1) && near(center.y, target.y, 1), 'C and a click put the place in the middle');
      await key('Escape');
      for (const [one, page_] of [['b', '予算'], ['o', '条例'], ['g', 'グラフ'], ['m', '地図'], ['n', '知らせ'], ['p', '人口'], ['i', '産業'], ['?', 'キーとマウス']]) {
        await key(one);
        check((await title()) === page_, `${one} opens ${page_}`);
        await key(one);
        check((await title()) === '', `${one} closes it`);
      }

      // ---- the menu of a place ----
      const [spot] = await show([[rx + 2, ry + 2]]);
      await page.mouse.click(...spot, { button: 'right' });
      check((await page.locator('.menu-list button').allInnerTexts()).map((line) => line.trim()).join() === 'ここを中央にする,問い合わせ,撤去', 'the right button without a tool opens three entries');
      await page.locator('.menu-list button', { hasText: '問い合わせ' }).click();
      await frames();
      check((await title()) !== '', `and asks: ${await title()}`);
      await key('Escape');
      const [station] = await show([[hx + 2, hy + 2]]);
      await page.mouse.click(...station, { button: 'right' });
      await page.locator('.menu-list button', { hasText: '撤去' }).click();
      await frames();
      check((await run(([x, y]) => window.oldcity2k.engine.query(x + 2, y + 2).building, [hx, hy])) !== 210 && (await tool()) === null, 'and removes');

      // ---- the menus ----
      for (const [entry, value] of [['ゆっくり', 2], ['ふつう', 3], ['速い', 4], ['最速', 5], ['停止', 1]]) {
        await menu('速さ', entry);
        check((await run(() => window.oldcity2k.engine.status().speed)) === value, `the menu 速さ: ${entry}`);
      }
      const settingOf = (part) => run((part) => JSON.parse(localStorage.getItem('oldcity2k'))[part], part);
      for (const [entry, part] of [['効果音', 'sound'], ['動く絵', 'animation'], ['ドットの字体', 'font'], ['計測の表示', 'meter']]) {
        const before = await settingOf(part);
        await menu('設定', entry);
        const after = await settingOf(part);
        check(after !== before, `the menu 設定: ${entry}, ${after}`);
        if (entry === '計測の表示') {
          const { x, y, width, height } = await box('#meter');
          check(x + width <= size.width && y + height <= size.height - 32, 'the meter lies over the map');
        }
        await menu('設定', entry);
      }
      await menu('設定', '設定の窓');
      check((await title()) === '設定', 'the menu 設定: the window');
      await page.locator('#sheet-close').click();
      await menu('表示', '地下');
      check(await run(() => window.oldcity2k.builder.underground), 'the menu 表示: 地下');
      await menu('表示', '地上');
      check(!(await run(() => window.oldcity2k.builder.underground)), 'the menu 表示: 地上');
      for (const entry of ['建物を隠す', '区画を見る', '道路や電線を隠す', '水を隠す', '木を隠す', '看板を出す']) {
        const state = () => page.locator('.switches button', { hasText: entry }).getAttribute('aria-checked');
        const before = await state();
        await menu('表示', entry);
        check((await state()) !== before, `the menu 表示: ${entry}`);
        await page.locator('.switches button', { hasText: entry }).click();
        await frames();
        check((await state()) === before, `the switch at the left: ${entry}`);
      }
      for (const entry of PAGES) {
        await menu('窓', entry);
        const shown = await title();
        const { x, y, width, height } = await box('#sheet');
        check(shown === entry, `the menu 窓: ${entry}`);
        check(x === 192 && y === 44 && width >= 420 && width <= 520 && y + height <= size.height - 44 + 1, `its window is over the map (${width} by ${Math.round(height)})`);
        const wide = await run(() => document.querySelector('#sheet-body').scrollWidth - document.querySelector('#sheet-body').clientWidth);
        check(wide <= 0, `nothing of ${entry} is cut (${wide})`);
        if (entry === '予算' || entry === '条例') {
          await key('3');
          const date = await run(() => window.oldcity2k.engine.status().ageInDays);
          await wait(500);
          check((await run(() => window.oldcity2k.engine.status().ageInDays)) === date && (await text('#sheet .stops')).includes('止まります'), `the time stands while ${entry} is open`);
          await key('Space');
        }
        if (['予算', 'グラフ', '地図'].includes(entry) && (first || entry === '地図')) await shot(`${name}-page-${PAGES.indexOf(entry)}`);
        if (entry === '人口') await key('Escape');
        else if (entry === '公債') await menu('窓', '窓を閉じる');
        else await page.locator('#sheet-close').click();
        await frames();
        check((await title()) === '', 'and closes');
      }
      await menu('窓', '情報の一覧');
      check((await title()) === '情報' && (await page.locator('#sheet .menu-entry').count()) === 10, 'the list of the pages');
      for (const entry of await page.locator('#sheet .menu-entry').allInnerTexts()) {
        await page.locator('#sheet .menu-entry', { hasText: entry.trim() }).click();
        await frames();
        check((await title()) === entry.trim() || (await title()) !== '情報', `the list opens ${await title()}`);
        await page.locator('#sheet-back').click();
      }
      await key('Escape');
      await menu('知らせ', '知らせの一覧');
      check((await title()) === '知らせ', 'the menu 知らせ');
      await page.locator('#sheet-close').click();
      await menu('ヘルプ', 'キーとマウス');
      check((await title()) === 'キーとマウス' && (await page.locator('.keys dt').count()) === 28, 'the list of the keys and the mouse');
      if (first) await shot(`${name}-keys`);
      await menu('ヘルプ', 'ライセンス');
      check((await title()) === 'ライセンス' && /Daniel Gimmer/.test(await text('#sheet-body')), 'the licenses');
      await key('Escape');
      await page.locator('.menu-name', { hasText: 'ファイル' }).click();
      await page.locator('.menu-name', { hasText: '災害' }).hover();
      check((await page.locator('.menu-list button').count()) === 9, 'the mouse goes from menu to menu');
      await shot(`${name}-menu`);
      await key('ArrowDown');
      check((await run(() => document.activeElement.textContent)) === '火災', 'the arrows go through the menu');
      await key('Escape');
      check(!(await own.shows('.menu-list')), 'Esc closes the menu');
      const off = () => run(() => window.oldcity2k.engine.emergency().disastersOff);
      const offBefore = await off();
      await menu('災害', '自然に起きる災害');
      check((await off()) !== offBefore, 'the menu 災害: the disasters of nature');
      await menu('災害', '自然に起きる災害');

      // ---- the small boards ----
      await menu('窓', '条例');
      const sign = page.locator('#sheet .corner').nth(3);
      const signBox = await sign.boundingBox();
      await sign.click();
      await frames();
      const small = await box('#board');
      check(small.width < 340 && small.x > signBox.x && small.x - signBox.x < 60 && near(small.y, signBox.y, 40), 'the small board lies beside the press');
      if (first) await shot(`${name}-board`);
      await page.mouse.click(size.width - 60, size.height - 120);
      await frames();
      check(!(await own.shows('#board')), 'a press beside it closes it');
      await key('Escape');
      await key('Escape');
      for (const [selector, words] of [['#column [aria-label="左に回す"]', '左に回す\n,'], ['#menubar .funds', '資金。押すと予算\nB'], ['#statusbar .undo', '直前の1回を戻す。日が進むと戻せません\nCtrl + Z'], ['.speeds button:nth-child(3)', 'ふつう\n2']]) {
        await page.mouse.move(...middle);
        await frames();
        await page.locator(selector).hover({ force: true });
        await wait(600);
        const shown = (await own.shows('#tip')) ? await text('#tip') : '';
        const area = shown && (await box('#tip'));
        check(shown.replace(/\s+/g, ' ') === words.replace(/\s+/g, ' ') && area.x >= 0 && area.y >= 0 && area.x + area.width <= size.width && area.y + area.height <= size.height, `the board of a button: ${shown.replace(/\s+/g, ' ')}`);
      }

      // ---- the file menu ----
      await menu('ファイル', '名前を変える');
      await page.locator('#sheet input').fill('試しの街');
      await page.keyboard.press('Enter');
      await frames();
      check((await text('.city-name')) === '試しの街' && (await title()) === '', 'the menu ファイル: the name');
      await menu('ファイル', '都市の一覧');
      await page.waitForFunction(() => document.querySelector('#sheet h2').textContent === '都市の一覧');
      check((await page.locator('#sheet .city').count()) === 1, 'the menu ファイル: the cities');
      await key('Escape');
      const [download] = await Promise.all([page.waitForEvent('download'), menu('ファイル', 'ファイルに書き出す')]);
      const saved = path.join(output, 'pc-check.sc2');
      await download.saveAs(saved);
      check(fs.statSync(saved).size > 1000, 'the menu ファイル: a file');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menu('ファイル', 'ファイルから開く')]);
      await chooser.setFiles(saved);
      await page.waitForFunction(() => window.oldcity2k.cities.current.name !== '試しの街');
      fs.rmSync(saved);
      check(true, 'the menu ファイル: the file opens');
      await run(() => window.oldcity2k.engine.allowDisasters(false));
      if ((await run(() => window.oldcity2k.engine.status().speed)) !== 1) await key('Space');

      // ---- the question of a year, over a page that stays ----
      const automatic = () => run(() => window.oldcity2k.status.automaticBudget);
      const before = await automatic();
      await menu('設定', '予算を自動で決める');
      check((await automatic()) !== before, 'the menu 設定: 予算を自動で決める');
      if (await automatic()) await menu('設定', '予算を自動で決める');
      await key('g');
      await key('4');
      await page.waitForFunction(() => window.oldcity2k.engine.status().question !== 0, null, { timeout: 60000 });
      await frames();
      check((await title()) !== 'グラフ' && !(await own.shows('#sheet-close')), `a question takes the place of a page: ${await title()}`);
      await key('Escape');
      await key('b');
      check((await toast()).includes('先に'), 'its answer comes first');
      await shot(`${name}-question`);
      await page.locator('#sheet-foot .primary').click();
      await frames();
      check((await run(() => window.oldcity2k.engine.status().question)) === 0, 'the answer lets the time go on');
      if ((await run(() => window.oldcity2k.engine.status().speed)) !== 1) await key('Space');
      await key('Escape');

      // ---- a disaster ----
      await show([[rx + 3, ry + 3]]);
      await menu('災害', '火災');
      check((await title()) === '火災', 'a disaster asks first');
      await page.getByRole('button', { name: '起こす', exact: true }).click();
      await page.waitForFunction(() => window.oldcity2k.status.disaster !== 0);
      await frames();
      const strip = await box('#alert');
      check(strip.x + strip.width <= size.width && strip.y >= 32 && strip.x > size.width / 2, 'the strip of the disaster lies at the top right');
      check((await text('#statusbar .alarm')) === '火災', 'the bar below names it');
      await pick(-2);
      check((await tool()) === -2, 'the fire brigade from the list');
      const [fire] = await show([[rx + 5, ry + 5]]);
      await page.mouse.move(...fire);
      await frames();
      await shot(`${name}-disaster`);
      await page.mouse.click(...fire);
      await frames();
      check((await run(() => window.oldcity2k.engine.emergency().units.length)) === 1, 'a click sends it');
      await key('Escape');

      // ---- the terrain of a new city ----
      if (first) {
        await menu('ファイル', '新しい都市');
        await wait(800);
        await page.getByRole('button', { name: '地形を直す' }).click();
        await page.waitForFunction(() => window.oldcity2k.editor.open);
        await wait(300);
        check((await page.locator('#column .land-tools button').count()) === 10 && !(await own.shows('.cell.group')), 'the ten tools of the terrain at the left');
        check(!(await own.shows('#statusbar .speeds')) && !(await own.shows('#column [aria-label="地図の窓"]')), 'what belongs to a city is away');
        const facts = () => run(() => window.oldcity2k.editor.facts.edits);
        const ground = await run(() => {
          const { x, y } = window.oldcity2k.engine.cityCenter();
          return [x, y];
        });
        for (const number of [2, 3, 5, 1, 13, 14, 12, 15]) {
          const before = await facts();
          await page.locator(`[data-land="${number}"]`).click();
          const at = await show([ground, [ground[0] + 4, ground[1]]]);
          await pull(at);
          check((await facts()) === before + 1 || (await toast()).length > 0, `the tool ${number} of the terrain: ${(await toast()) || 'done'}`);
          if (number === 2) {
            check((await facts()) === before + 1, 'a pull changes the terrain');
            await key('Control+z');
            check((await facts()) === before, 'Ctrl + Z takes it back');
          }
        }
        await page.locator('[data-land="12"]').click();
        const at = await show([ground, [ground[0] + 4, ground[1]]]);
        await pull(at, false);
        await shot(`${name}-terrain`);
        await key('Escape');
        await page.mouse.up();
        await page.locator('[data-land="6"]').click();
        await frames();
        const sea = await run(() => window.oldcity2k.editor.facts.seaLevel);
        await page.locator('#land-confirm').click();
        await frames();
        check((await run(() => window.oldcity2k.editor.facts.seaLevel)) === sea + 1, 'the sea rises with its button');
        await page.getByRole('button', { name: 'この地形で始める' }).click();
        await page.waitForFunction(() => !window.oldcity2k.editor.open && window.oldcity2k.cities.current?.name === '新しい都市');
        await wait(300);
        check((await own.shows('.cell.group')) && !(await own.shows('#column .land-tools')) && !(await own.shows('#dock')), 'the tools of the city are back');
        await page.getByRole('button', { name: '電気の一覧', exact: true }).click();
        const missing = page.locator('.fly [data-tool="42"]');
        check((await missing.getAttribute('aria-disabled')) === 'true' && (await missing.innerText()).includes('使えません'), 'a tool that the city does not have yet');
        await shot(`${name}-missing`);
        await missing.click({ force: true });
        await frames();
        check((await tool()) === null && (await toast()).includes('「原子力発電所」は'), `a press tells why: ${await toast()}`);
        await key('Escape');
      }

      // ---- from one screen to the other ----
      const desk = () => run(() => document.documentElement.dataset.screen === 'desk');
      const phone = async () => !(await desk()) && (await own.shows('#tools')) && (await own.shows('#bar')) && !(await own.shows('#menubar'));
      await pick(72);
      await page.setViewportSize({ width: 1099, height: 800 });
      await wait(200);
      check((await phone()) && (await tool()) === null, '1099 pixels show the screen for a phone');
      if (first) await shot(`${name}-1099`);
      await page.setViewportSize({ width: 1100, height: 800 });
      await wait(200);
      check((await desk()) && (await own.shows('#menubar')), '1100 pixels show the screen for a mouse');
      await menu('設定', 'スマホ向け');
      await wait(200);
      check(await phone(), 'the setting スマホ向け');
      await page.getByRole('button', { name: 'メニュー', exact: true }).click();
      await page.locator('#sheet .menu-entry', { hasText: '設定' }).click();
      await page.locator('#sheet').getByText('PC向け', { exact: true }).click();
      await page.setViewportSize({ width: 1000, height: 800 });
      await wait(200);
      check((await desk()) && (await title()) === '設定', 'the setting PC向け holds in a narrow window');
      await page.reload();
      await page.waitForFunction(() => document.documentElement.dataset.state === 'ready');
      check(await desk(), 'and after another visit');
      await menu('設定', '自動');
      await wait(200);
      check(await phone(), 'the setting 自動 follows the window');
      await page.setViewportSize(size);
      await wait(200);
      check(await desk(), 'and its width');
      await own.context.close();
    }

    // ---- a finger ----
    where = 'touch';
    const tablet = await openPage({ width: 1280, height: 800 }, {}, { isMobile: true, hasTouch: true });
    check((await tablet.run(() => document.documentElement.dataset.screen)) === undefined, 'a wide screen for fingers keeps the screen for a phone');
    await tablet.page.getByRole('button', { name: '見本の都市で始める' }).tap();
    await tablet.page.waitForFunction(() => window.oldcity2k.cities.current);
    await wait(600);
    await tablet.page.getByRole('button', { name: 'メニュー', exact: true }).tap();
    await wait(600);
    await tablet.page.locator('#sheet .menu-entry', { hasText: '設定' }).tap();
    await wait(600);
    await tablet.page.locator('#sheet').getByText('PC向け', { exact: true }).tap();
    await wait(600);
    check((await tablet.run(() => document.documentElement.dataset.screen)) === 'desk' && (await tablet.run(() => innerWidth)) === 1280, 'the setting PC向け with fingers');
    await tablet.page.locator('#sheet-close').tap();
    await wait(600);
    await tablet.page.locator('.speeds button').first().tap();
    const { house } = await places(tablet);
    await tablet.page.getByRole('button', { name: '公共の一覧', exact: true }).tap();
    await wait(600);
    await tablet.page.locator('.fly [data-tool="156"]').tap();
    const [finger] = await tablet.show([[house[0] + 2, house[1] + 2]]);
    const rich = await tablet.funds();
    await tablet.page.touchscreen.tap(...finger);
    await wait(300);
    check((await tablet.funds()) === rich - 500, 'a finger builds');
    await wait(600);
    await tablet.page.locator('.cell', { hasText: '調べる' }).tap();
    await wait(600);
    await tablet.page.touchscreen.tap(...finger);
    await wait(300);
    check((await tablet.title()) === '警察署', 'a finger asks');
    await tablet.context.close();
  } catch (error) {
    problems.push(`${where} ${error.stack}`);
  }
  await browser.close();
  server.close();
  problems.forEach((problem) => console.log(`PROBLEM ${problem}`));
  console.log(problems.length ? 'FAIL' : 'PASS');
  process.exitCode = problems.length ? 1 : 0;
})();
