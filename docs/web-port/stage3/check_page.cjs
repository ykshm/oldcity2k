// Builds and asks on the page of web/dist in headless Chrome, as an iPhone with
// touch: every step is a finger on the screen. It also measures the frames while
// a finger pulls a handle, and makes the pictures. Refer to ../stage3.md.
//
// node check_page.cjs <web/dist> <output folder for the screenshots> [quick]
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const [dist, output, quick] = process.argv.slice(2);
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const [ROAD, HIGHWAY, TUNNEL, RAIL, SUBWAY, WIRES, PIPES] = [72, 73, 74, 84, 85, 36, 48];

// helpers in the page: they find places with the plans of the engine, which change nothing
function helpers() {
  const { engine, camera, builder } = window.oldcity2k;
  const edge = engine.status().edge;
  const base = { x: camera.x, y: camera.y };
  const order = Array.from({ length: edge * edge }, (_, at) => ({ x: Math.floor(at / edge), y: at % edge }));
  const center = engine.cityCenter();
  order.sort((a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y));
  const middle = (tile, size = 1) => {
    const corners = engine.tileCorners(tile.x, tile.y);
    // the middle of a building of `size` tiles whose first tile this is
    return [corners.reduce((sum, corner) => sum + corner[0], 0) / 4, corners.reduce((sum, corner) => sum + corner[1], 0) / 4 + (size - 1) * 8];
  };
  window.check = {
    /** The nearest place where a tool from there over (dx, dy) gives a plan that `test` accepts. */
    find(tool, [dx, dy], test, skip = 0) {
      const accept = eval(`(${test})`);
      for (const a of order) {
        const b = { x: a.x + dx, y: a.y + dy };
        if (b.x < 0 || b.y < 0 || b.x >= edge || b.y >= edge) continue;
        const plan = engine.plan(tool, a, b);
        if (accept(plan, a, b, engine) && skip-- <= 0) return { a, b, plan: { state: plan.state, cost: plan.cost, reason: plan.reason, tiles: plan.tiles.length } };
      }
      return null;
    },
    /** Bring a tile to a point of the screen, and give that point. */
    show(tile, x = camera.middleX, y = camera.middleY, size = 1) {
      camera.stop();
      const [cityX, cityY] = middle(tile, size);
      camera.goTo(cityX - (x - camera.middleX) / camera.zoom, cityY - (y - camera.middleY) / camera.zoom);
      return camera.toScreen(cityX, cityY);
    },
    at: (tile, size = 1) => camera.toScreen(...middle(tile, size)),
    knobs: () => builder.handles.layout().map(({ part, x, y }) => ({ part, x, y })),
    target: (part = 'a') => builder.handles.middle(builder.targets, part),
    plan: () => builder.plan && { ...builder.plan, tiles: builder.plan.tiles.length },
    save: () => {
      const bytes = engine.saveCity();
      let hash = 0;
      for (const byte of bytes) hash = (hash * 31 + byte) | 0;
      return `${bytes.length} ${hash}`;
    },
    zoom: (zoom) => camera.zoomAt(zoom, camera.middleX, camera.middleY),
    home: () => camera.goTo(base.x, base.y),
  };
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };

  const openPage = async (size, density) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`HTTP ${response.status()} ${response.url()}`));
    await page.goto(base);
    await page.waitForFunction(() => document.documentElement.dataset.state, null, { timeout: 60000 });
    // the first screen of stage 4
    await page.getByRole('button', { name: '見本の都市で始める' }).tap();
    await page.locator('#start').waitFor({ state: 'hidden' });
    await page.evaluate(helpers);
    const client = await context.newCDPSession(page);
    const own = {
      page,
      client,
      in: (name, ...values) => page.evaluate(([name, values]) => window.check[name](...values), [name, values]),
      press: async (name) => {
        await page.getByRole('button', { name, exact: true }).tap();
        await wait(60);
      },
      tap: async ([x, y]) => {
        await page.touchscreen.tap(x, y);
        await wait(60);
      },
      pick: async (category, tool) => {
        await own.press(category);
        await wait(260);
        await page.locator(`[data-tool="${tool}"]`).tap();
        await wait(300);
      },
      leave: async () => {
        // after 確定 it lies at the same place, and takes no quick second press (../stage7-small.md)
        await wait(300);
        if (await page.getByRole('button', { name: '取消', exact: true }).isVisible()) await own.press('取消');
        if (await page.getByRole('button', { name: 'やめる', exact: true }).isVisible()) await own.press('やめる');
        await wait(60);
      },
      funds: () => page.evaluate(() => window.oldcity2k.engine.status().funds),
      dock: async () => (await page.locator('#dock').innerText()).replace(/\s+/g, ' '),
      toast: () => page.locator('#toast').textContent(),
      drag: async ([x, y], [toX, toY], { steps = 12, pace = 16, hold = 0, release = true } = {}) => {
        const sent = [];
        const send = (type, points) => sent.push(client.send('Input.dispatchTouchEvent', { type, touchPoints: points }));
        const begin = Date.now();
        send('touchStart', [{ x, y }]);
        for (let step = 1; step <= steps; step++) {
          await wait(Math.max(0, begin + step * pace - Date.now()));
          send('touchMove', [{ x: x + ((toX - x) * step) / steps, y: y + ((toY - y) * step) / steps }]);
        }
        await wait(hold);
        if (release) send('touchEnd', []);
        await Promise.all(sent);
        await wait(60);
      },
      lift: () => client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
      shot: async (name) => {
        await page.waitForFunction(() => window.oldcity2k.map.complete, null, { timeout: 20000 });
        await wait(300);
        await page.screenshot({ path: path.join(output, `${name}.png`) });
      },
      confirmable: () => page.locator('#confirm').isEnabled(),
    };
    return own;
  };

  for (const [name, size, density] of [['375x549', { width: 375, height: 549 }, 2], ['393x736', { width: 393, height: 736 }, 3]]) {
    where = name;
    const own = await openPage(size, density);
    const { page } = own;
    const main = name === '393x736';
    const shot = (picture) => own.shot(main ? picture : `small-${picture}`);
    await own.press('止める');

    // the sheets
    for (const [at, category] of ['土地', '区画', '交通', '電気水道', '施設'].entries()) {
      await own.press(category);
      await wait(300);
      const cards = await page.locator('#sheet [data-tool]').count();
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll('#sheet .tool, #sheet .tool b, #sheet .tool small')].filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent),
      );
      check(cards === [7, 8, 10, 15, 22][at] && cut.length === 0, `${category}: ${cards} cards, no text is cut ${cut.join(' ')}`);
      if (at === 2 || at === 1 || at === 4) await shot(`page-sheet-${['', 'zones', 'traffic', '', 'civic'][at]}`);
      await own.press('閉じる');
    }
    // the test city has every tool, so one is taken away for a moment
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      engine.tools = () => Object.getPrototypeOf(engine).tools.call(engine).map((tool) => (tool.tool === 171 || tool.tool === 42 ? { ...tool, available: 0 } : tool));
    });
    await own.press('施設');
    await wait(260);
    const off = page.locator('#sheet .off').first();
    check((await off.count()) === 1, 'a tool that the city does not have is pale');
    if (await off.count()) {
      await off.scrollIntoViewIfNeeded();
      if (main) await own.shot('page-sheet-missing');
      await off.tap({ force: true });
      check((await page.locator('#dock').isHidden()) && /建てられます|使えます/.test(await own.toast()), `and says why: ${await own.toast()}`);
    }
    await own.press('閉じる');
    await page.evaluate(() => delete window.oldcity2k.engine.tools);

    // every kind of edit: the cost on the bar is what the funds lose
    const ready = '(plan, a, b) => plan.state === 1 && plan.span === 0 && plan.refused === 0 && plan.tiles.every((tile) => tile.mark === 1)';
    const some = '(plan) => plan.state === 1';
    const edits = [
      ['交通', ROAD, 'straight road', [4, 0], ready],
      ['交通', ROAD, 'road with a corner', [4, 2], ready, 'page-road'],
      ['交通', HIGHWAY, 'highway', [6, 0], ready],
      ['交通', RAIL, 'rail', [3, 1], ready],
      ['交通', SUBWAY, 'subway', [3, 1], ready],
      ['交通', 76, 'bus station', 2, ready],
      ['電気水道', WIRES, 'wires', [3, 2], ready],
      ['電気水道', 38, 'coal power', 4, ready, 'page-building'],
      ['電気水道', PIPES, 'pipes', [3, 2], ready, 'page-underground'],
      ['電気水道', 49, 'pump', 1, ready],
      ['区画', 108, 'homes', [2, 3], ready],
      ['区画', 120, 'shops, some tiles refused', [3, 3], '(plan) => plan.state === 1 && plan.refused > 2 && plan.placed > 5 && plan.tiles.some((tile) => tile.mark === 0 && tile.reason !== 10)', 'page-zone'],
      ['区画', 97, 'airport', [2, 2], ready, 'page-tall'],
      ['施設', 156, 'police', 3, ready],
      ['施設', 146, 'library', 2, ready],
      ['施設', 145, 'college', 4, ready],
      ['施設', 171, 'stadium', 4, ready],
      ['施設', 168, 'small park', 1, ready],
      ['土地', 2, 'raise land', [2, 2], some],
      ['土地', 1, 'level land', [3, 3], some],
      ['土地', 12, 'trees', [2, 2], ready],
      ['土地', 0, 'bulldoze', [3, 2], '(plan) => plan.state === 1 && plan.affected > 0', 'page-bulldoze'],
      ['土地', 4, 'dezone', [2, 2], some],
    ];
    for (const [category, tool, title, shape, test, picture] of edits) {
      const point = typeof shape === 'number';
      // the engine names a building of 3 or 4 tiles by its second tile
      const shift = point && shape > 2 ? 1 : 0;
      const found = await own.in('find', tool, point ? [0, 0] : shape, test);
      if (!found) {
        check(false, `${title}: no place`);
        continue;
      }
      await own.pick(category, tool);
      const first = { x: found.a.x - shift, y: found.a.y - shift };
      const under = await page.getByRole('switch', { name: '地下を表示する' }).getAttribute('aria-checked');
      check((under === 'true') === [SUBWAY, PIPES].includes(tool), `${title}: the ${under === 'true' ? 'underground' : 'ground'} shows`);
      const last = point ? first : found.b;
      const middle = { x: Math.round((first.x + last.x) / 2), y: Math.round((first.y + last.y) / 2) };
      await own.in('show', middle, size.width / 2 - 10, size.height * 0.4, point ? shape : 1);
      await wait(80);
      const before = await own.funds();
      await own.tap(await own.in('at', first, point ? shape : 1));
      if (!point) await own.tap(await own.in('at', last));
      let plan = await own.in('plan');
      const text = await own.dock();
      check(plan?.state === 1 && plan.cost === found.plan.cost, `${title}: plan ${plan?.cost}, bar: ${text}`);
      check(text.includes(`$${plan.cost.toLocaleString('en-US')}`) && text.includes(`残り $${(before - plan.cost).toLocaleString('en-US')}`), `${title}: the bar has the cost and the rest`);
      check((await own.in('knobs')).length === (point ? 1 : 2), `${title}: the handles show`);
      if (picture) await shot(picture);
      const dockCut = await page.evaluate(() => [...document.querySelectorAll('#dock b, #dock span, #dock output')].filter((part) => part.offsetParent && part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent));
      check(dockCut.length === 0, `${title}: no text of the bar is cut ${dockCut.join(' ')}`);
      await own.press('確定');
      let after = await own.funds();
      // people near a prison or a plant can refuse it: try again
      for (let turn = 0; turn < 20 && after === before && /反対/.test(await own.toast()); turn++) {
        await own.press('確定');
        after = await own.funds();
      }
      check(before - after === plan.cost && (await own.in('plan')) === null, `${title}: funds ${before} -> ${after}`);
      if (picture === 'page-road' || picture === 'page-building') await shot(`${picture}-built`);
      // since stage 5b the page asks for the game and the team
      if (title === 'stadium') await own.press('あとで決める');
      await own.leave();
      check((await page.getByRole('switch', { name: '地下を表示する' }).getAttribute('aria-checked')) === 'false', `${title}: the ground shows after the tool`);
    }

    // the same tool goes on, and a press of 700 ms confirms too
    let found = await own.in('find', ROAD, [3, 0], ready);
    await own.pick('交通', ROAD);
    for (let turn = 0; turn < 3; turn++) {
      found = await own.in('find', ROAD, [3, 0], ready);
      await own.in('show', found.a, size.width / 2, size.height * 0.35);
      await own.tap(await own.in('at', found.a));
      await own.tap(await own.in('at', found.b));
      const before = await own.funds();
      const button = await page.locator('#confirm').boundingBox();
      const point = [button.x + button.width / 2, button.y + button.height / 2];
      await own.drag(point, [point[0] + 5, point[1] + 3], { steps: 4, hold: turn * 350 });
      check((await own.funds()) === before - found.plan.cost, `road ${turn + 1} of 3 with the same tool, press of ${64 + turn * 350} ms`);
    }

    // cancel
    found = await own.in('find', ROAD, [3, 0], ready);
    await own.in('show', found.a, size.width / 2, size.height * 0.35);
    let saved = await own.in('save');
    await own.tap(await own.in('at', found.a));
    await own.tap(await own.in('at', found.b));
    await own.press('取消');
    check((await own.in('plan')) === null && (await own.in('save')) === saved, 'cancel leaves the city as it was');
    await own.leave();

    // a place that does not work
    found = await own.in('find', 38, [0, 0], '(plan) => plan.state === 0 && plan.reason === 5 && plan.tiles.length === 16 && plan.tiles.some((tile) => tile.mark === 1)');
    await own.pick('電気水道', 38);
    const first = { x: found.a.x - 1, y: found.a.y - 1 };
    await own.in('show', first, size.width / 2 - 10, size.height * 0.4, 4);
    await wait(60);
    await own.tap(await own.in('at', first, 4));
    check(!(await own.confirmable()), `refused: ${await own.dock()}`);
    saved = await own.in('save');
    const box = await page.locator('#confirm').boundingBox();
    await own.tap([box.x + 20, box.y + 20]);
    check((await own.in('save')) === saved, 'and a press of the button does nothing');
    await shot('page-refused');
    // pull the building
    const pull = async (part, dx, dy) => {
      const knob = (await own.in('knobs')).find((known) => known.part === part);
      const from = await own.in('target', part);
      await own.drag([knob.x + 6, knob.y - 5], [knob.x + 6 + dx, knob.y - 5 + dy], { release: false, hold: 60 });
      const held = await own.in('target', part);
      return { knob, from, held };
    };
    let pulled = await pull('a', -70, 40);
    if (main) await own.shot('page-pull-building');
    await own.lift();
    check(Math.abs(pulled.held[0] - pulled.from[0] + 70) < 40 && Math.abs(pulled.held[1] - pulled.from[1] - 40) < 24, `a pull by -70, 40 moves the building by ${(pulled.held[0] - pulled.from[0]).toFixed(0)}, ${(pulled.held[1] - pulled.from[1]).toFixed(0)}`);
    await own.leave();

    // handles of a road and an area
    for (const [category, tool, test] of [['交通', ROAD, ready], ['区画', 108, ready]]) {
      found = await own.in('find', tool, [3, 2], test);
      await own.pick(category, tool);
      await own.in('show', found.a, size.width / 2, size.height * 0.35);
      await own.tap(await own.in('at', found.a));
      // pull the finish out of the start, then move the start
      pulled = await pull('b', 60, 60);
      if (main && tool === ROAD) await own.shot('page-pull-road');
      const far = Math.hypot(pulled.held[0] - (pulled.knob.x + 66), pulled.held[1] - (pulled.knob.y + 55));
      await own.lift();
      await wait(60);
      check(Math.abs(pulled.held[0] - pulled.from[0] - 60) < 36 && Math.abs(pulled.held[1] - pulled.from[1] - 60) < 20 && far > 45, `tool ${tool}: 終 follows by ${(pulled.held[0] - pulled.from[0]).toFixed(0)}, ${(pulled.held[1] - pulled.from[1]).toFixed(0)}, ${far.toFixed(0)} from the finger`);
      const finish = await own.in('target', 'b');
      pulled = await pull('a', -64, 0);
      await own.lift();
      await wait(60);
      check(Math.abs(pulled.held[0] - pulled.from[0] + 64) < 36 && Math.hypot((await own.in('target', 'b'))[0] - finish[0]) < 1, `tool ${tool}: 始 follows, 終 stays`);
      await own.leave();
    }

    // near the edges and corners, the handles are where a finger can press them
    const free = await page.evaluate(() => ({ ...window.oldcity2k.builder.handles.free }));
    let placed = 0;
    let missed = 0;
    for (const [category, tool] of [['交通', ROAD], ['施設', 145]]) {
      await own.pick(category, tool);
      for (const zoom of [1, 2, 4]) {
        await own.in('zoom', zoom);
        for (const x of [14, size.width / 2, size.width - 14]) {
          for (const y of [free.top + 14, (free.top + free.bottom) / 2, free.bottom - 90]) {
            await page.evaluate(() => window.oldcity2k.builder.cancel());
            const hidden = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id !== 'map', [x, y]);
            if (hidden) continue;
            await own.tap([x, y]);
            if (!(await own.in('plan'))) continue;
            placed++;
            const good = await page.evaluate(() => {
              const { builder } = window.oldcity2k;
              const knobs = builder.handles.layout();
              const clear = knobs.every((knob) => document.elementFromPoint(knob.x, knob.y)?.id === 'map' && knob.x > 20 && knob.x < innerWidth - 20);
              const apart = knobs.length < 2 || Math.hypot(knobs[0].x - knobs[1].x, knobs[0].y - knobs[1].y) >= 56;
              return knobs.length === (builder.point ? 1 : 2) && clear && apart;
            });
            if (!good) missed++;
          }
        }
      }
      await own.leave();
    }
    check(placed >= 36 && missed === 0, `${placed} places near the edges: ${missed} without good handles`);
    await own.in('zoom', 2);
    // at the edge of the screen the map moves
    found = await own.in('find', ROAD, [0, 0], ready);
    await own.pick('交通', ROAD);
    await own.in('show', found.a, size.width / 2, size.height * 0.4);
    await own.tap(await own.in('at', found.a));
    const eye = await page.evaluate(() => window.oldcity2k.camera.x);
    const knob = (await own.in('knobs')).find(({ part }) => part === 'b');
    await own.drag([knob.x, knob.y], [size.width - 6, knob.y], { hold: 1200 });
    const moved = (await page.evaluate(() => window.oldcity2k.camera.x)) - eye;
    check(moved > 20, `a handle at the edge moves the map by ${moved.toFixed(0)}`);
    // one finger still moves the map while a tool is chosen
    const planned = await own.in('target', 'a');
    await own.drag([60, 80], [160, 80], { hold: 100 });
    const now = await own.in('target', 'a');
    check(Math.abs(now[0] - planned[0] - 91) < 10, 'one finger moves the map, and the plan with it');
    await own.leave();

    // a bridge
    const bridge = '(plan, a, b, engine) => plan.state === 2 && plan.question === 1 && plan.options.length > 2 && (() => { const { building, ground } = engine.query(b.x, b.y); return ground < 2; })()';
    for (const span of [[9, 0], [0, 9], [12, 0], [0, 12], [7, 0], [0, 7]]) if ((found = await own.in('find', ROAD, span, bridge))) break;
    check(found !== null, `a place for a bridge: ${JSON.stringify(found)}`);
    if (found) {
      await own.pick('交通', ROAD);
      await own.in('zoom', 1);
      await own.in('show', { x: Math.round((found.a.x + found.b.x) / 2), y: Math.round((found.a.y + found.b.y) / 2) }, size.width / 2, size.height * 0.4);
      await own.tap(await own.in('at', found.a));
      await own.tap(await own.in('at', found.b));
      await shot('page-bridge-ask');
      const button = page.getByRole('button', { name: '橋を選ぶ' });
      check(await button.isVisible(), `the bar asks: ${await own.dock()}`);
      await button.tap();
      await wait(300);
      await shot('page-bridge');
      const options = await page.locator('#sheet .choice').allInnerTexts();
      check(options.length === (await own.in('plan')).options.length, `the choices: ${options.join(' / ').replace(/\n+/g, ' ')}`);
      await page.locator('#sheet .choice').nth(1).tap();
      await wait(300);
      await shot('page-bridge-chosen');
      const cost = (await own.in('plan')).cost;
      check(options[1].includes(cost.toLocaleString('en-US')) && (await own.confirmable()), `the chosen bridge: ${await own.dock()}`);
      await own.press('選び直す');
      await wait(300);
      check((await page.locator('#sheet .choice').count()) === options.length, 'it can be chosen again');
      await page.locator('#sheet .choice').nth(1).tap();
      await wait(300);
      const before = await own.funds();
      await own.press('確定');
      check(before - (await own.funds()) === cost, `the bridge costs ${cost}`);
      await own.leave();
      await own.in('zoom', 2);
    }
    // a bridge of the power lines comes without a question
    for (const span of [[9, 0], [0, 9], [12, 0], [0, 12], [7, 0], [0, 7]]) if ((found = await own.in('find', WIRES, span, '(plan) => plan.state === 1 && plan.span > 2'))) break;
    if (found) {
      await own.pick('電気水道', WIRES);
      await own.in('zoom', 1);
      await own.in('show', found.a, size.width / 2, size.height * 0.4);
      await own.tap(await own.in('at', found.a));
      await own.tap(await own.in('at', found.b));
      check(/橋 \d+マスを含む/.test(await own.dock()), `power lines over water: ${await own.dock()}`);
      await own.leave();
      await own.in('zoom', 2);
    }
    check(found !== null, 'a place for power lines over water');

    // the next city
    const border = '(plan, a, b) => plan.state === 2 && plan.question === 2';
    for (const span of [[-3, 0], [0, -3], [3, 0], [0, 3]]) if ((found = await own.in('find', ROAD, span, border))) break;
    check(found !== null, 'a place at the edge of the map');
    if (found) {
      await own.pick('交通', ROAD);
      await own.in('show', found.b, size.width / 2, size.height * 0.4);
      for (const answer of ['0', '1']) {
        await wait(60);
        await own.tap(await own.in('at', found.a));
        await own.tap(await own.in('at', found.b));
        await page.locator('#confirm').tap();
        await wait(300);
        if (answer === '1') await shot('page-neighbor');
        const texts = await page.locator('#sheet .choice').allInnerTexts();
        await page.locator(`#sheet [data-answer="${answer}"]`).tap();
        await wait(300);
        const cost = (await own.in('plan')).cost;
        const text = await own.dock();
        if (answer === '0') await own.press('取消');
        else {
          const before = await own.funds();
          await own.press('確定');
          check(before - (await own.funds()) === cost, `the connection costs ${cost}`);
        }
        check(texts.length === 2 && text.includes(answer === '1' ? '隣の街へ' : 'つながない'), `the next city, ${answer}: ${text}`);
      }
      await own.leave();
    }

    // a tunnel: the bar gives its length, and the button is the consent
    found = await own.in('find', TUNNEL, [0, 0], '(plan) => plan.state === 1 && plan.tiles.length > 2');
    if (found) {
      await own.pick('交通', TUNNEL);
      await own.in('show', found.a, size.width / 2, size.height * 0.4);
      await own.tap(await own.in('at', found.a));
      const before = await own.funds();
      const text = await own.dock();
      if (main) await own.shot('page-tunnel');
      await own.press('確定');
      check(/出口まで\d+マス/.test(text) && before - (await own.funds()) === found.plan.cost, `tunnel: ${text}`);
      await own.leave();
    } else console.log(`note ${where} the city has no place for a tunnel`);

    // underground by hand, and the bulldozer there
    await own.in('home');
    const layer = page.getByRole('switch', { name: '地下を表示する' });
    await layer.tap();
    await wait(200);
    check((await layer.getAttribute('aria-checked')) === 'true' && (await page.evaluate(() => window.oldcity2k.map.underground)), 'the button shows the underground');
    await layer.tap();
    await wait(100);
    await own.pick('土地', 0);
    await layer.tap();
    await wait(200);
    const pipe = await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      for (let x = 20; x < 100; x++) for (let y = 20; y < 100; y++) if (engine.query(x, y).undergroundTile > 15 && engine.query(x, y).undergroundTile < 31 && engine.plan(0, { x, y }, { x, y }, { underground: true }).state === 1) return { x, y };
    });
    await own.in('show', pipe, size.width / 2, size.height * 0.4);
    await own.tap(await own.in('at', pipe));
    await own.tap(await own.in('at', pipe));
    const deep = await own.dock();
    const old = await page.evaluate(({ x, y }) => window.oldcity2k.engine.query(x, y).undergroundTile, pipe);
    await own.press('確定');
    const rest = await page.evaluate(({ x, y }) => window.oldcity2k.engine.query(x, y).undergroundTile, pipe);
    check(deep.includes('撤去(地下)') && old > 0 && rest === 0, `the bulldozer takes a pipe: ${deep}, ${old} -> ${rest}`);
    await own.leave();
    check((await layer.getAttribute('aria-checked')) === 'false', 'and the ground comes back');

    // queries
    for (const [kind, test] of [
      ['road', '({ building }) => building === 29 || building === 30'],
      ['shop or office', '({ building }) => building > 165 && building < 176'],
      ['police', '({ building }) => building === 210'],
      ['water', '({ ground }) => ground === 2 || ground === 3'],
      ['open zone', '({ ground, zone }) => ground === 1 && zone > 0'],
      ['power plant', '({ facilityType, facility }) => facility && facilityType === 1'],
    ]) {
      const tile = await page.evaluate((test) => {
        const accept = eval(`(${test})`);
        const { engine } = window.oldcity2k;
        for (let x = 0; x < 128; x++) for (let y = 0; y < 128; y++) if (accept(engine.query(x, y))) return { x, y };
        return null;
      }, test);
      if (!tile) {
        check(kind === 'open zone', `${kind}: none in the city`);
        continue;
      }
      await own.in('show', tile, size.width / 2, size.height * 0.28);
      await wait(60);
      await own.tap(await own.in('at', tile));
      await wait(300);
      const text = (await page.locator('#sheet').innerText()).replace(/\s+/g, ' ');
      check((await page.locator('#sheet').isVisible()) && !/undefined|NaN/.test(text), `query, ${kind}: ${text}`);
      if (kind === 'shop or office') await shot('page-query');
      if (kind === 'police' && main) await own.shot('page-query-police');
    }
    await own.drag([200, 180], [120, 180]);
    await wait(300);
    check(await page.locator('#sheet').isHidden(), 'moving the map closes the query and asks nothing');

    // time runs on while a plan shows
    found = await own.in('find', ROAD, [4, 0], ready);
    await own.pick('交通', ROAD);
    await own.in('show', found.a, size.width / 2, size.height * 0.4);
    await own.tap(await own.in('at', found.a));
    await own.tap(await own.in('at', found.b));
    await own.press('進める');
    const day = await page.evaluate(() => window.oldcity2k.status.ageInDays);
    await wait(1500);
    check((await page.evaluate(() => window.oldcity2k.status.ageInDays)) > day && (await own.in('plan')) !== null, 'time passes while a plan shows');
    await own.press('止める');
    const before = await own.funds();
    await own.press('確定');
    check(before - (await own.funds()) === found.plan.cost, 'and the plan can be confirmed');
    await own.leave();

    // widest areas: the time of one plan
    if (main) {
      const times = await page.evaluate(() => {
        const { engine } = window.oldcity2k;
        const time = (tool, a, b) => {
          const start = performance.now();
          engine.plan(tool, a, b);
          engine.planCorners();
          return Number((performance.now() - start).toFixed(1));
        };
        const all = [{ x: 0, y: 0 }, { x: 127, y: 127 }];
        return {
          'zone 128': time(108, ...all),
          'bulldoze 128': time(0, ...all),
          'trees 128': time(12, ...all),
          'water 128': time(13, ...all),
          'level 20': time(1, { x: 50, y: 50 }, { x: 69, y: 69 }),
          'lower 20': time(3, { x: 50, y: 50 }, { x: 69, y: 69 }),
        };
      });
      console.log(`     one plan, ms: ${JSON.stringify(times)}`);
    }

    const small = await page.evaluate(() => [...document.querySelectorAll('button:not(.corner)')].filter((button) => button.offsetParent && Math.min(button.offsetWidth, button.offsetHeight) < 44).map((button) => button.textContent));
    check(small.length === 0, `buttons under 44 pixels: ${small.join(' ')}`);
    await page.context().close();
  }

  // frames while a finger pulls a handle and time passes
  if (!quick) {
    for (const [name, size, density] of [['375x549', { width: 375, height: 549 }, 2], ['393x736', { width: 393, height: 736 }, 3]]) {
      where = name;
      const own = await openPage(size, density);
      const { page, client } = own;
      for (const speed of ['速い', '最速']) {
        for (const rate of [1, 4]) {
          for (const [title, category, tool] of [['road', '交通', ROAD], ['homes', '区画', 108], ['level land', '土地', 1], ['coal power', '電気水道', 38]]) {
            await own.press('速さを選ぶ');
            await own.press(speed);
            await own.pick(category, tool);
            await own.in('home');
            await wait(400);
            await own.tap([size.width / 2, size.height * 0.4]);
            await client.send('Emulation.setCPUThrottlingRate', { rate });
            await wait(600);
            await page.evaluate(() => {
              window.oldcity2k.meter.reset();
              window.frames = { gaps: [], last: 0 };
              const frame = (now) => {
                if (window.frames.last) window.frames.gaps.push(now - window.frames.last);
                window.frames.last = now;
                window.frames.id = requestAnimationFrame(frame);
              };
              window.frames.id = requestAnimationFrame(frame);
            });
            const { x, y } = (await own.in('knobs')).at(-1);
            // circles for 6 seconds with one finger
            const sent = [];
            const send = (type, points) => sent.push(client.send('Input.dispatchTouchEvent', { type, touchPoints: points }));
            const begin = Date.now();
            send('touchStart', [{ x, y }]);
            for (let step = 1; step <= 375; step++) {
              await wait(Math.max(0, begin + step * 16 - Date.now()));
              const turn = step / 30;
              send('touchMove', [{ x: x + 70 * Math.sin(turn), y: y - 45 + 45 * Math.cos(turn) }]);
            }
            const result = await page.evaluate(() => {
              cancelAnimationFrame(window.frames.id);
              const { gaps } = window.frames;
              const { work, plan, sync } = window.oldcity2k.meter;
              const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
              return { gap: mean, gapMost: Math.max(...gaps), late: (gaps.filter((gap) => gap > 17).length * 100) / gaps.length, work: work.mean, workMost: work.most, plans: plan.count, plan: plan.mean, planMost: plan.most, sync: sync.mean };
            });
            send('touchEnd', []);
            await Promise.all(sent);
            await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
            await wait(300);
            console.log(`     ${where} ${speed}, ${title}, CPU 1/${rate}: ${Object.entries(result).map(([key, value]) => `${key} ${Number(value.toFixed(2))}`).join(', ')}`);
            await own.leave();
          }
        }
      }
      await page.context().close();
    }
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages, no failed requests');
  process.exitCode = problems.length ? 1 : 0;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
