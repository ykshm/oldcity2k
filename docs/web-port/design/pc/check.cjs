// The sample of the screens for a desktop browser, in headless Chrome with a mouse and keys.
// It writes the screenshots into ./shots. Refer to README.md.
//
// NODE_PATH=$(npm root -g) node docs/web-port/design/pc/check.cjs
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SHOTS = path.join(__dirname, 'shots');
const PAGE = path.join(__dirname, 'index.html');
const SIZES = [[1280, 800], [1920, 1080]];
const [UPSTREAM, PANELS, ALL] = [0, 1, 2];
const [ROAD, HOMES, HOSPITAL] = [72, 108, 158];
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

(async () => {
  fs.rmSync(SHOTS, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };
  const same = (one, other, text) => check(JSON.stringify(one) === JSON.stringify(other), `${text}${JSON.stringify(one) === JSON.stringify(other) ? '' : ` (${JSON.stringify(one)}, not ${JSON.stringify(other)})`}`);

  const source = fs.readFileSync(PAGE, 'utf8');
  check(source.startsWith('<!DOCTYPE html>') && source.includes('<title>') && source.includes('<meta name="claude:search" content="'), 'the head of the page');
  check(source.length < 2 * 1024 * 1024, `the size: ${Math.round(source.length / 1024)} KiB`);

  async function open(width, height, options = {}) {
    const context = await browser.newContext({ viewport: { width, height }, ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const [noise, outside] = [[], []];
    page.on('console', (message) => noise.push(message.text()));
    page.on('pageerror', (error) => noise.push(error.message));
    page.on('request', (request) => !/^(file|data):/.test(request.url()) && outside.push(request.url()));
    await page.goto(pathToFileURL(PAGE).href);
    await page.waitForFunction(() => city.complete && !stale);
    return { context, page, noise, outside };
  }
  /** Texts that are cut, and parts beside the screen. */
  const faults = (page) =>
    page.evaluate(() => {
      const shown = [...document.querySelectorAll('#strip *, #game *')].filter((part) => part.getClientRects().length > 0 && !part.closest('svg, #toast, #tag'));
      const room = find('#game').getBoundingClientRect();
      const cut = shown.filter((part) => part.textContent.trim() && part.clientWidth > 0 && getComputedStyle(part).overflowX !== 'auto' && part.scrollWidth > part.clientWidth + 1 && !['chrome', 'windows', 'pop'].includes(part.id)).map((part) => `cut: ${part.className || part.id || part.tagName} ${part.textContent.slice(0, 20)}`);
      const beside = shown.filter((part) => { const box = part.getBoundingClientRect(); return box.width > 0 && (box.left < room.left - 1 || box.right > room.right + 1 || (box.bottom > room.bottom + 1 && !part.closest('.page, .side-body'))); }).map((part) => `beside: ${part.className || part.id || part.tagName} ${part.textContent.slice(0, 20)}`);
      const over = shown.filter((part) => part.matches('.art img') && part.offsetHeight > part.parentElement.clientHeight).map((part) => `over its box: ${part.closest('button')?.textContent}`);
      return [...cut, ...beside, ...over];
    });

  for (const [width, height] of SIZES) {
    const { context, page, noise, outside } = await open(width, height);
    const { mouse, keyboard } = page;
    const shot = async (name) => {
      await wait(450);
      await page.screenshot({ path: path.join(SHOTS, `${width}x${height}-${name}.png`) });
    };
    const state = () => page.evaluate(() => ({ funds, placed: placed.size, tool, draft: draft !== null, windows: windows.size, speed, zoom: camera.zoom }));
    /** The screen points of two tiles, from which the tool can build all tiles, with the map on top. */
    const spot = (tool, x, y) =>
      page.evaluate(([id, dx, dy]) => {
        const room = find('#game').getBoundingClientRect();
        const point = (tile) => toScreen(...tileMiddle(...tile)).map((value, at) => value + [room.left, room.top][at]);
        const free = (tile) => { const [px, py] = point(tile); return document.elementFromPoint(px, py) === map && String(tileAt(px - room.left, py - room.top)) === String(tile); };
        const [cx, cy] = middle();
        const tiles = Array.from({ length: EDGE * EDGE }, (_, at) => [at % EDGE, Math.floor(at / EDGE)]);
        const far = (tile) => { const [px, py] = toScreen(...tileMiddle(...tile)); return Math.hypot(px - cx, py - cy); };
        tiles.sort((a, b) => far(a) - far(b));
        const most = (Math.abs(dx) + 1) * (DATA.tools[id].shape === 1 ? 1 : Math.abs(dy) + 1) + (DATA.tools[id].shape === 1 ? Math.abs(dy) : 0);
        for (const start of tiles) {
          const end = [start[0] + dx, start[1] + dy];
          if (!inside(end) || !free(start) || !free(end)) continue;
          const result = compute(id, start, end);
          if (result.ok && !result.note && (DATA.tools[id].shape === 0 || result.placed === most)) return [point(start), point(end), result.cost];
        }
        return null;
      }, [tool, x, y]);
    const pull = async ([from, to], steps = 6) => {
      await mouse.move(...from);
      await mouse.down();
      await mouse.move(...to, { steps });
    };
    /** Choose a tool with the mouse in the way of the plan. */
    const pick = async (plan, tool) => {
      if (plan === UPSTREAM) {
        const at = await page.evaluate((id) => GROUPS.findIndex(({ tools }) => tools.includes(id)), tool);
        const cell = page.locator('.cell.group').nth(at);
        const box = await cell.boundingBox();
        // a long press
        await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await mouse.down();
        await wait(420);
        await mouse.up();
        await page.locator(`.fly [data-tool="${tool}"]`).click();
      } else if (plan === PANELS) {
        const at = await page.evaluate((id) => DATA.categories.findIndex(({ groups }) => groups.some(({ tools }) => tools.includes(id))), tool);
        if (!(await page.locator(`#cards .card[data-tool="${tool}"]`).count())) await page.locator(`#rail [data-category="${at}"]`).click();
        await page.locator(`#cards .card[data-tool="${tool}"]`).click();
      } else await page.locator(`#all [data-tool="${tool}"]`).click();
    };

    for (const plan of [UPSTREAM, PANELS, ALL]) {
      where = `${width}x${height} plan ${plan + 1}`;
      await page.locator('#strip button').nth(plan).click();
      await page.evaluate(() => { setSpeed(0); placed = new Map(); undoable = null; Object.assign(camera, { x: 1540, y: 1390, zoom: 1 }); if (plan === 1) showCards(2); redraw(); });
      same(await faults(page), [], 'nothing is cut or beside the screen');

      // ---- build when the button goes up ----
      await page.locator('#strip button', { hasText: '離したら建つ' }).click();
      let built;
      for (const [tool, name, x, y] of [[ROAD, 'road', 5, 3], [HOMES, 'zone', 3, 2], [HOSPITAL, 'building', 0, 0]]) {
        await pick(plan, tool);
        same((await state()).tool, tool, `${name}: chosen`);
        const place = await spot(tool, x, y);
        check(place !== null, `${name}: a free place`);
        const before = await state();
        await pull(place);
        const tag = await page.locator('#tag').textContent();
        check(tag.includes(`$${place[2].toLocaleString('en-US')}`), `${name}: the cost beside the cursor: ${tag}`);
        same((await state()).funds, before.funds, `${name}: nothing is paid before the button goes up`);
        if (tool === HOMES) await shot(`plan${plan + 1}-build`);
        await mouse.up();
        const after = await state();
        same(after.funds, before.funds - place[2], `${name}: paid`);
        const own = await page.evaluate((id) => [...placed.values()].filter((thing) => thing.id === id).length, tool);
        check(own > 0 && !after.draft, `${name}: ${own} tiles are built`);
        if (tool === HOSPITAL) built = before;
      }
      check((await state()).placed !== 0, 'the three are there');
      await page.locator('[data-live="undo"]').click();
      const undone = await state();
      check(undone.placed === built.placed && undone.funds === built.funds, 'one step back');

      // ---- take back ----
      await pick(plan, ROAD);
      let place = await spot(ROAD, 4, 0);
      let before = await state();
      await pull(place);
      await keyboard.press('Escape');
      await mouse.up();
      same([(await state()).placed, (await state()).tool], [before.placed, ROAD], 'Escape takes the plan away, and keeps the tool');
      await pull(place);
      await mouse.down({ button: 'right' });
      await mouse.up({ button: 'right' });
      await mouse.up();
      same([(await state()).placed, (await state()).draft], [before.placed, false], 'the right button takes the plan away');
      await mouse.click(...place[0], { button: 'right' });
      same((await state()).tool, null, 'the right button drops the tool');

      // ---- confirm first ----
      await page.locator('#strip button', { hasText: '置いてから確定' }).click();
      for (const [tool, name, x, y] of [[ROAD, 'road', 5, 2], [HOMES, 'zone', 2, 3], [HOSPITAL, 'building', 0, 0]]) {
        await pick(plan, tool);
        place = await spot(tool, x, y);
        before = await state();
        await pull(place);
        await mouse.up();
        same([(await state()).placed, await page.locator('#dock.planning').isVisible()], [before.placed, true], `${name}: the strip asks`);
        if (tool === ROAD) {
          // the handle at the end moves it
          const shorter = await page.evaluate(() => { const room = find('#game').getBoundingClientRect(); return toScreen(...tileMiddle(draft.end[0], draft.end[1] - 1)).map((value, at) => value + [room.left, room.top][at]); });
          await pull([place[1], shorter]);
          await mouse.up();
          same(await page.evaluate(() => draft.result.cost), place[2] - 10, 'the handle moves the end');
          if (width === 1280) await shot(`plan${plan + 1}-confirm`);
          await keyboard.press('Enter');
          same((await state()).funds, before.funds - place[2] + 10, `${name}: Enter builds`);
        } else {
          await page.locator('#dock .primary').click();
          same((await state()).funds, before.funds - place[2], `${name}: the button builds`);
        }
      }
      place = await spot(HOSPITAL, 0, 0);
      before = await state();
      await pull(place);
      await mouse.up();
      await page.locator('#dock .ghost').click();
      same([(await state()).placed, (await state()).draft], [before.placed, false], 'the button takes the plan away');
      await keyboard.press('Escape');
      same((await state()).tool, null, 'Escape drops the tool');
      await page.locator('#strip button', { hasText: '離したら建つ' }).click();

      // ---- the map ----
      place = await spot(ROAD, 0, 0);
      const camera = () => page.evaluate(() => [Math.round(window.eval('camera').x), Math.round(window.eval('camera').y)]);
      for (const [name, button, key] of [['the right button', 'right'], ['the middle button', 'middle'], ['the space key', 'left', ' ']]) {
        await keyboard.press('x');
        const [from, paid] = [await camera(), await state()];
        if (key) await keyboard.down(key);
        await mouse.move(...place[0]);
        await mouse.down({ button });
        await mouse.move(place[0][0] + 60, place[0][1] + 40, { steps: 4 });
        await mouse.up({ button });
        if (key) await keyboard.up(key);
        const to = await camera();
        same([to[0] - from[0], to[1] - from[1]], [-60, -40], `${name} moves the map`);
        same((await state()).placed, paid.placed, `${name} builds nothing`);
        same((await state()).speed, 0, `${name} leaves the speed`);
        await keyboard.press('Escape');
      }
      await mouse.move(...place[0]);
      const under = () => page.evaluate(([x, y]) => { const room = find('#game').getBoundingClientRect(); return toWorld(x - room.left, y - room.top).map(Math.round); }, place[0]);
      const spotBefore = await under();
      await mouse.wheel(0, -100);
      await wait(60);
      same([(await state()).zoom, await under()], [2, spotBefore], 'one notch of the wheel: 200%, around the cursor');
      await mouse.wheel(0, 100);
      await wait(60);
      same((await state()).zoom, 1, 'one notch back: 100%');

      // ---- keys ----
      for (const [key, test, expected] of [
        ['e', () => window.eval('camera').zoom, 2], ['q', () => window.eval('camera').zoom, 1], ['-', () => window.eval('camera').zoom, 0.5], ['0', () => window.eval('camera').zoom, 1],
        ['3', () => speed, 3], [' ', () => speed, 0], [' ', () => speed, 3], ['x', () => tool, 0], [']', () => tool, 1], ['[', () => tool, 0], ['z', () => tool, -20], ['Escape', () => tool, null], ['u', () => under, true], ['u', () => under, false],
      ]) {
        await keyboard.press(key);
        same(await page.evaluate(test), expected, `the key "${key}"`);
      }
      await page.evaluate(() => setSpeed(0));
      const from = await camera();
      await keyboard.down('d');
      await wait(200);
      await keyboard.up('d');
      check((await camera())[0] > from[0] + 40, 'the key "d" moves the map');
      await keyboard.down('ArrowLeft');
      await wait(200);
      await keyboard.up('ArrowLeft');

      // ---- information ----
      const pages = await page.evaluate(() => INFO_KEYS);
      const shownPage = (key) => page.evaluate((own) => (plan === 1 ? info === own : windows.has(own)), key);
      for (const key of pages) {
        if (plan === UPSTREAM) {
          const name = await page.evaluate((own) => PAGES[own].title, key);
          if (key === 'news') { await page.locator('#menubar button', { hasText: '知らせ' }).click(); await page.locator('.menu button').first().click(); }
          else if (key === 'disasters') { await page.evaluate(() => openPage('disasters')); }
          else { await page.locator('#menubar > button', { hasText: '窓' }).click(); await page.locator('.menu button', { hasText: name }).first().click(); }
        } else if (plan === PANELS) {
          if (!(await page.locator('#info').count())) await page.locator('#rail button', { hasText: '情報' }).click();
          await page.locator('#info .tabs button').nth(pages.indexOf(key)).click();
        } else await page.locator('.topbar .bar-button').nth(1 + pages.indexOf(key)).click();
        await wait(60);
        check(await shownPage(key), `${key}: open`);
        same(await faults(page), [], `${key}: nothing is cut`);
        if (plan !== PANELS) { await page.locator(`.window[data-page="${key}"] .close`).click(); same(await shownPage(key), false, `${key}: closed`); }
      }
      if (plan === PANELS) {
        await page.locator('#info .tabs button').first().click();
        await shot('plan2-info');
        await page.locator('#info .close').click();
        same(await page.locator('#info').count(), 0, 'the column of the information is closed');
      }
      await keyboard.press('b');
      check(await shownPage('budget'), 'the key "b" opens the budget');
      await keyboard.press('b');
      same(await shownPage('budget'), false, 'and closes it');

      // ---- windows ----
      if (plan !== PANELS) {
        await keyboard.press('g');
        await keyboard.press('m');
        same((await state()).windows, 2, 'two windows at once');
        const graph = page.locator('.window[data-page="graphs"]');
        const old = await graph.boundingBox();
        const other = await page.locator('.window[data-page="maps"]').boundingBox();
        await pull([[old.x + 60, old.y + 12], [old.x + 130, old.y + 52]]);
        await mouse.up();
        const now = await graph.boundingBox();
        same([now.x - old.x, now.y - old.y], [70, 40], 'a window moves');
        same((await page.locator('.window[data-page="maps"]').boundingBox()).x, other.x, 'the other one stays');
        check(await graph.evaluate((part) => part.classList.contains('front')), 'the moved window is in front');
        await shot(`plan${plan + 1}-windows`);
        await page.evaluate(() => setSpeed(4));
        const date = await page.evaluate(() => year * 12 + month);
        await wait(1300);
        check((await page.evaluate(() => year * 12 + month)) > date, 'the time goes on beside them');
        await page.evaluate(() => setSpeed(0));
        await keyboard.press('Escape');
        await keyboard.press('Escape');
        same((await state()).windows, 0, 'Escape closes both');
      }

      // ---- queries, names of buttons, menus ----
      await pick(plan, ROAD);
      place = await spot(ROAD, 0, 0);
      await keyboard.down('Shift');
      await mouse.click(...place[0]);
      await keyboard.up('Shift');
      check((await shownPage('ask')) && (await state()).placed === before.placed, 'Shift and a click ask, and build nothing');
      await page.evaluate(() => (plan === 1 ? closeInfo() : closeWindow('ask')));
      await keyboard.press('Escape');
      await page.locator('.funds').hover();
      await wait(450);
      check((await page.locator('#tip').textContent()).includes('予算'), 'the name of a button, and its key');
      await mouse.move(...place[0]);
      await mouse.click(...place[0], { button: 'right' });
      same(await page.locator('#pop .menu button').count(), 3, 'the menu of the right button without a tool');
      await keyboard.press('Escape');
      if (width === 1280 && plan === UPSTREAM) {
        const cell = await page.locator('.cell.group').nth(6).boundingBox();
        await mouse.click(cell.x + cell.width - 6, cell.y + cell.height - 6);
        await page.locator('.fly button').nth(1).hover();
        await wait(400);
        await shot('plan1-list');
        await keyboard.press('Escape');
        await page.locator('#menubar button', { hasText: '窓' }).click();
        await shot('plan1-menu');
        await keyboard.press('Escape');
      }
      if (width === 1280 && plan === ALL) {
        await page.locator('#all [data-tool="158"]').hover();
        await shot('plan3-help');
      }
      if (plan === PANELS) {
        await page.locator('#rail button', { hasText: '施設' }).click();
        await page.locator('#cards .sign-i').nth(2).click();
        same(await faults(page), [], 'the cards of the facilities');
        await wait(100);
        check((await page.locator('#tip.pinned:not([hidden]) li').count()) > 2, 'the sign on a card opens its explanation');
        if (width === 1280) await shot('plan2-help');
        await keyboard.press('Escape');
        same(await page.locator('#tip').isVisible(), false, 'Escape closes it');
      }
      // ---- a disaster ----
      await page.evaluate(() => startDisaster(DATA.disasters[0]));
      same([await page.locator('#alert').isVisible(), await faults(page)], [true, []], 'the strip of a disaster');
      await page.locator('#alert button').last().click();
    }
    where = `${width}x${height}`;
    same(noise, [], 'the console is empty');
    same(outside, [], 'no request to the outside');
    await context.close();
  }

  // ---- a phone ----
  {
    const { context, page, noise, outside } = await open(393, 852, { deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    where = '393x852';
    same(await page.locator('#narrow').textContent(), 'PC の画面の見本です。広い画面で開くと実際の大きさで触れます', 'the line');
    check(await page.locator('#narrow').isVisible(), 'the line is shown');
    for (const plan of [UPSTREAM, PANELS, ALL]) {
      where = `393x852 plan ${plan + 1}`;
      await page.locator('#strip button').nth(plan).tap();
      await wait(100);
      const box = await page.locator('#game').boundingBox();
      check(Math.abs(box.width - 393) < 1 && box.y + box.height <= 852 && (await page.evaluate(() => document.documentElement.scrollWidth)) <= 393, `all of it is on the screen: ${Math.round(box.width)}x${Math.round(box.height)}`);
      same(await page.evaluate(() => find('#game').offsetWidth), 1280, 'as wide as 1280');
      same(await faults(page), [], 'nothing is cut');
      // a mouse at the small size
      await page.evaluate((id) => choose(id), HOSPITAL);
      const [point, paid] = await page.evaluate(() => {
        const room = find('#game').getBoundingClientRect();
        for (let x = 0; x < EDGE; x++) for (let y = 0; y < EDGE; y++) {
          const [px, py] = toScreen(...tileMiddle(x, y)).map((value, at) => (value * room.width) / 1280 + [room.left, room.top][at]);
          if (document.elementFromPoint(px, py) === map && compute(158, [x, y], [x, y]).ok) return [[px, py], funds];
        }
      });
      await page.touchscreen.tap(...point);
      same(await page.evaluate(() => funds), paid - 500, 'a tap builds at its place');
      if (plan === UPSTREAM) await wait(300), await page.screenshot({ path: path.join(SHOTS, '393x852-plan1.png') });
    }
    where = '393x852';
    same(noise, [], 'the console is empty');
    same(outside, [], 'no request to the outside');
    await context.close();
  }
  await browser.close();
  const files = fs.readdirSync(SHOTS);
  where = '';
  check(files.length <= 20, `${files.length} pictures`);
  console.log(problems.length ? `\n${problems.length} problems:\n${problems.join('\n')}` : '\nall checks passed');
  process.exit(problems.length ? 1 : 0);
})();
