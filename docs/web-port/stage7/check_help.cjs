// The boards that explain the tools, on the page of web/dist in headless Chrome as an
// iPhone with touch. Refer to ../stage7.md.
//
// node check_help.cjs <web/dist> <output folder for the screenshots> <stage7.md>
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, record] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

/** The lines and sources of the record, by the number of the tool: `72`, or `地形 2`. */
function readRecord() {
  const known = {};
  let own = null;
  for (const line of fs.readFileSync(record, 'utf8').split('\n')) {
    const title = line.match(/^#### (.+)\((地形 \d+|-?\d+)\)$/);
    if (title) known[title[2]] = own = { name: title[1], lines: [], sources: [] };
    else if (line.startsWith('#')) own = null;
    else if (own && line.startsWith('| ') && !line.startsWith('| 文 ')) {
      const [text, source] = line.slice(2, -2).split(' | ');
      own.lines.push(text);
      own.sources.push(source);
    }
  }
  return known;
}

const PAGES = [
  ['393x852', { width: 393, height: 852 }, 3, 'smooth'],
  ['393x852-dots', { width: 393, height: 852 }, 3, 'pixel'],
  ['375x667', { width: 375, height: 667 }, 2, 'smooth'],
  ['375x667-dots', { width: 375, height: 667 }, 2, 'pixel'],
];
const SHOTS = {
  '393x852': ['cards-交通', 'cards-区画', 'tool-72', 'tool-42', 'land-15'],
  '393x852-dots': ['tool-72'],
  '375x667-dots': ['cards-区画', 'cards-交通', 'tool-156', 'land-dock', 'land-13', 'missing'],
  '375x667': ['cards-施設', 'missing'],
};
/** The least size of the part of a sign that takes a press, and the most of the page that a board takes. */
const SIGN = 32;
const MOST = 0.45;
const CATEGORIES = ['土地', '区画', '交通', '電気水道', '施設'];

(async () => {
  const known = readRecord();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };
  check(Object.values(known).every(({ sources }) => sources.length > 0 && sources.every((source) => source && /:\d/.test(source))), 'each line of the record has a source');

  for (const [name, size, density, font] of PAGES) {
    where = name;
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    await context.addInitScript((font) => localStorage.setItem('oldcity2k', JSON.stringify({ font, meter: false })), font);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`${where} console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`${where} page error: ${error.message}`));
    await page.goto(base);
    await page.waitForFunction(() => document.documentElement.dataset.state === 'ready', null, { timeout: 60000 });

    const press = async (label) => {
      await page.getByRole('button', { name: label, exact: true }).first().tap();
      await wait(300);
    };
    const shot = async (what) => {
      if (!SHOTS[name]?.includes(what)) return;
      await wait(400);
      await page.screenshot({ path: path.join(output, `help-${name}-${what}.png`) });
    };
    const chosen = () => page.evaluate(() => window.oldcity2k.builder.tool?.tool ?? null);
    const title = () => page.locator('#sheet h2').innerText();
    const boardOpen = () => page.locator('#board').isVisible();
    const sheetOpen = async () => (await page.locator('#sheet.open').count()) === 1;
    const scrolled = () => page.evaluate(() => document.querySelector('#sheet-body').scrollTop);
    /** The middle of a part, and a press on a place. */
    const middle = async (selector) => {
      const { x, y, width, height } = await page.locator(selector).boundingBox();
      return [x + width / 2, y + height / 2];
    };
    const tap = ([x, y]) => page.touchscreen.tap(x, y);
    /** Scroll the sheet until such a part, right of `least`, lies at a height. */
    const bring = (selector, y, least = 0) =>
      page.evaluate(([selector, y, least]) => {
        const middle = (part) => { const { left, right, top, bottom } = part.getBoundingClientRect(); return [(left + right) / 2, (top + bottom) / 2]; };
        for (const part of document.querySelectorAll(`#sheet ${selector}`)) {
          document.querySelector('#sheet-body').scrollTop += middle(part)[1] - y;
          const [x, at] = middle(part);
          if (Math.abs(at - y) < 8 && x > least) return [x, at];
        }
        return null;
      }, [selector, y, least]);
    /** What is cut, beside the screen, too small for a finger, or over another part. */
    const faults = () =>
      page.evaluate((sign) => {
        const shown = (part) => part.getClientRects().length > 0 && getComputedStyle(part).visibility === 'visible' && !part.closest('[inert]');
        const parts = [...document.querySelectorAll('#game *')].filter(shown);
        const wide = parts.filter((part) => part.textContent.trim() && part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1).map((part) => `cut: ${part.textContent.slice(0, 20)}`);
        const beside = parts.filter((part) => { const { left, right, width } = part.getBoundingClientRect(); return width > 0 && (left < -1 || right > innerWidth + 1); }).map((part) => `beside: ${part.className}`);
        const small = parts.filter((part) => part.matches('button') && !part.matches('#shade') && Math.min(part.offsetWidth, part.offsetHeight) < (part.matches('.corner') ? sign : 44)).map((part) => `small: ${part.textContent || part.ariaLabel}`);
        // the part of a line that its scrolling board shows
        const box = (part) => {
          const { left, right, top, bottom } = part.getBoundingClientRect();
          const view = part.closest('#board-text')?.getBoundingClientRect();
          return view ? { left, right, top: Math.max(top, view.top), bottom: Math.min(bottom, view.bottom) } : { left, right, top, bottom };
        };
        const covers = (one, other) => one.left < other.right - 0.5 && other.left < one.right - 0.5 && one.top < other.bottom - 0.5 && other.top < one.bottom - 0.5;
        // an open board covers the strip and the cards
        const open = !document.querySelector('#board').hidden;
        const boxes = [...document.querySelectorAll(open ? '#board :is(h2, #board-close, dt, dd, li, .help-missing, #board-foot)' : '#sheet.open :is(.tool, h3), .land-dock > .dock-row > *')].filter(shown).map((part) => [part.className || part.textContent.slice(0, 12), box(part)]).filter(([, one]) => one.bottom > one.top);
        const over = boxes.flatMap(([a, one], at) => boxes.slice(at + 1).filter(([, other]) => covers(one, other)).map(([b]) => `${a} over ${b}`));
        // the picture of a sign lies on no letter of its card
        const signs = [...document.querySelectorAll('.tool-box')].filter(shown).flatMap((card) => {
          const picture = card.querySelector('.corner svg').getBoundingClientRect();
          return [...card.querySelectorAll('.tool b, .tool small')].filter((text) => {
            const range = document.createRange();
            range.selectNodeContents(text);
            return [...range.getClientRects()].some((line) => covers(line, picture));
          }).map((text) => `sign over ${text.textContent}`);
        });
        return [...wide, ...beside, ...small, ...over, ...signs];
      }, SIGN);
    const read = () =>
      page.evaluate(() => {
        const texts = (selector) => [...document.querySelectorAll(selector)].map((part) => part.textContent);
        const [labels, use, board, text] = [texts('#board dt'), document.querySelector('#board-foot .primary'), document.querySelector('#board'), document.querySelector('#board-text')];
        // the end of the lines can be reached, and the last line that shows is faint until then
        const follows = text.scrollHeight - text.clientHeight > 4;
        const faint = text.classList.contains('more');
        text.scrollTop = text.scrollHeight;
        const last = text.querySelector('li:last-child').getBoundingClientRect().bottom <= text.getBoundingClientRect().bottom + 0.5;
        text.scrollTop = 0;
        return { title: board.querySelector('h2').textContent, rows: Object.fromEntries(texts('#board dd').map((value, at) => [labels[at], value])), lines: texts('#board li'), missing: texts('#board .help-missing')[0] ?? '', use: use ? !use.disabled : null, part: board.offsetHeight / document.querySelector('#game').offsetHeight, seen: Math.round(text.clientHeight), follows, whole: last && faint === follows };
      });
    const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
    /** The numbers that the page must show, straight from the engine. */
    const expected = ({ tool, shape, size, cost, output }) => {
      const money = `$${cost.toLocaleString('en-US')}`;
      const rows = { 費用: cost === 0 || tool === 88 ? '無料' : tool === 73 ? `${money}/区間` : shape === 0 && tool !== 74 ? money : `${money}/マス`, 大きさ: `${size === 1 ? '1マス' : `${size}×${size}マス`}${shape === 0 ? '' : 'ごと'}` };
      if (output) rows['最大出力'] = `${output.toLocaleString('en-US')}MW`;
      return rows;
    };

    await press('見本の都市で始める');
    await wait(700);
    if (await page.getByRole('button', { name: '止める', exact: true }).isVisible()) await press('止める');
    const tools = await page.evaluate(() => window.oldcity2k.engine.tools());
    tools.push({ tool: -10, shape: 0, size: 1, cost: 0, available: 1, output: 0 });
    const seen = [];
    const bad = { lines: [], values: [], fit: [], picked: [], back: [], high: [], ends: [], press: [] };
    const [parts, views] = [[], []];
    let whole = 0;
    for (const category of CATEGORIES) {
      await press(category);
      const cards = await page.evaluate(() => [...document.querySelectorAll('#sheet [data-tool]')].map((card) => [Number(card.dataset.tool), document.querySelector(`[data-help="${card.dataset.tool}"]`)?.ariaLabel]));
      check(cards.length > 0 && cards.every(([tool, label]) => label === `${known[tool]?.name}の説明`), `${category}: each of the ${cards.length} cards has a sign with its name`);
      const wrong = await faults();
      check(wrong.length === 0, `${category}: the cards fit ${wrong.join(' | ')}`);
      await shot(`cards-${category}`);
      for (const [tool] of cards) {
        seen.push(tool);
        const facts = tools.find((one) => one.tool === tool);
        const help = page.locator(`[data-help="${tool}"]`);
        await page.locator('.tool-box', { has: help }).scrollIntoViewIfNeeded();
        const top = await scrolled();
        // the whole of the part takes the press, and the rest of the card does not
        const press = await page.evaluate((tool) => {
          const [sign, card] = [document.querySelector(`[data-help="${tool}"]`), document.querySelector(`[data-tool="${tool}"]`)];
          const [own, whole] = [sign.getBoundingClientRect(), card.getBoundingClientRect()];
          const at = (x, y) => document.elementFromPoint(x, y)?.closest('button');
          const signs = [[own.right - own.width / 2, own.top + own.height / 2], [own.left + 1, own.bottom - 1], [own.left + 1, own.top + 1]].every(([x, y]) => at(x, y) === sign);
          const cards = [[whole.left + whole.width / 2, whole.top + whole.height / 2], [whole.right - 8, whole.bottom - 6], [own.left - 2, own.top + 8]].every(([x, y]) => at(x, y) === card);
          return [signs && cards && !sign.parentElement.closest('button') && !card.querySelector('button'), own.width, own.height, sign.firstElementChild.getBoundingClientRect().width];
        }, tool);
        if (press[0] !== true || press[1] !== 32 || press[2] !== 32 || press[3] !== 18) bad.press.push(`${tool}: ${press}`);
        await help.tap();
        // the board rises for 160 ms, and the guard waits 250: its buttons can lie where the sign was
        await wait(300);
        if ((await chosen()) !== null) bad.picked.push(tool);
        const now = await read();
        const own = known[tool];
        if (!own || !same(now.lines, own.lines) || now.lines.length < 3 || now.lines.length > 8 || now.title !== own.name) bad.lines.push(tool);
        if (!same(now.rows, expected(facts)) || now.use !== facts.available > 0 || (now.missing === '') !== facts.available > 0) bad.values.push(`${tool} ${JSON.stringify(now.rows)}`);
        if (now.part > MOST) bad.high.push(`${tool} ${now.part}`);
        if (!now.whole) bad.ends.push(tool);
        parts.push(now.part);
        views.push(now.seen);
        if (!now.follows) whole++;
        const faulty = await faults();
        if (faulty.length) bad.fit.push(`${tool}: ${faulty.join(' | ')}`);
        await shot(`tool-${tool}`);
        // by turns with its button, and beside it: on the map and on the sheet
        const way = seen.length % 3;
        if (way === 0) await page.locator('#board-close').tap();
        else await tap(way === 1 ? [60, 200] : [size.width / 2, (await page.locator('#board').boundingBox()).y - 8]);
        // longer than the guard waits: the next sign can lie at the same place
        await wait(300);
        if ((await boardOpen()) || !(await sheetOpen()) || (await chosen()) !== null || (await title()) !== category || Math.abs((await scrolled()) - top) > 1) bad.back.push(tool);
      }
      await press('閉じる');
    }
    check(same([...seen].sort(), tools.map(({ tool }) => tool).filter((tool) => seen.includes(tool)).sort()) && seen.length === Object.keys(known).filter((key) => !key.startsWith('地形')).length, `${seen.length} tools have a board and a record`);
    check(bad.lines.length === 0, `the lines are those of the record, 3 to 8 ${bad.lines}`);
    check(bad.values.length === 0, `the numbers are those of the engine ${bad.values}`);
    check(bad.press.length === 0, `each sign takes a press on 32 x 32 pixels in the corner, and the rest of the card picks ${bad.press.join(' // ')}`);
    check(bad.high.length === 0, `no board takes more than ${MOST} of the page: ${Math.min(...parts).toFixed(3)} to ${Math.max(...parts).toFixed(3)} ${bad.high}`);
    check(bad.ends.length === 0 && Math.min(...views) >= 50, `the lines scroll to their end, and fade before it. ${whole} need no scrolling, the least height for them is ${Math.min(...views)} ${bad.ends}`);
    check(bad.fit.length === 0, `every board fits ${bad.fit.join(' // ')}`);
    check(bad.picked.length === 0, `the sign picks no tool ${bad.picked}`);
    check(bad.back.length === 0, `the button and a press beside the board close only the board ${bad.back}`);

    // ---- to use a tool: from its card, and from its board ----
    await press('交通');
    await page.locator('[data-tool="72"]').tap();
    await wait(300);
    check((await chosen()) === 72 && !(await sheetOpen()), 'a press on the card picks the tool');
    await press('交通');
    await page.locator('[data-help="84"]').tap();
    await wait(300);
    check((await chosen()) === 72 && (await boardOpen()), 'the board of another tool leaves the picked one');
    await press('この道具を使う');
    check((await chosen()) === 84 && !(await sheetOpen()) && !(await boardOpen()), 'the button of the board picks its tool and closes both');
    await page.evaluate(() => window.oldcity2k.builder.pick(null));

    // ---- quick presses: the second one is not for what came under the finger ----
    await press('施設');
    await page.locator('[data-help]').first().tap();
    await wait(300);
    const under = { '×': await middle('#board-close'), この道具を使う: await middle('#board-foot .primary') };
    await page.locator('#board-close').tap();
    await wait(400);
    for (const [name, [, y]] of Object.entries(under)) {
      // a sign where the button of the board will be
      const place = await bring('.corner', y, name === '×' ? size.width - 40 : 0);
      if (!place) { check(false, `no sign comes to the place of ${name}`); continue; }
      for (const gap of [0, 60, 150]) {
        await tap(place);
        await wait(gap);
        await tap(place);
        await wait(400);
        check((await boardOpen()) && (await sheetOpen()) && (await chosen()) === null, `two presses on a sign, ${gap} ms between them, do not press 「${name}」`);
        if (gap < 150) { await tap([60, 200]); await wait(400); }
      }
      await tap(place);
      await wait(300);
      check(!(await boardOpen()) && ((await chosen()) !== null) === (name !== '×'), `and the next press does: 「${name}」`);
      if (name !== '×') await page.evaluate(() => window.oldcity2k.builder.pick(null));
      if (!(await sheetOpen())) await press('施設');
    }
    // at once, but at another place: it is meant
    await page.evaluate(() => (document.querySelector('#sheet-body').scrollTop = 0));
    await page.locator('[data-help]').first().tap();
    await page.locator('#board-close').tap();
    await wait(200);
    check(!(await boardOpen()) && (await sheetOpen()), 'a quick press on 「×」 closes the board when the sign lay elsewhere');
    // through the dark part to a card just above the board
    await wait(300);
    const sign = page.locator('[data-help="156"]');
    await sign.tap();
    await wait(400);
    const { y: edge } = await page.locator('#board').boundingBox();
    await press('説明を閉じる');
    const card = await bring('.tool', edge - 9);
    const open156 = () => page.evaluate(() => document.querySelector('[data-help="156"]').click());
    await open156();
    await wait(400);
    check((await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, card)) === 'shade', 'a card lies under the dark part');
    await tap(card);
    await tap(card);
    await wait(300);
    check(!(await boardOpen()) && (await sheetOpen()) && (await chosen()) === null, 'two presses beside the board close it and pick no card');
    await open156();
    await wait(400);
    await tap([60, 200]);
    await page.locator('[data-help="157"]').tap();
    await wait(300);
    check(await boardOpen(), 'a press beside the board and a quick one on another sign open its board');
    await press('説明を閉じる');
    await bring('.tool', card[1]);
    // a card, twice: the sheet goes, and no sign answers
    await tap(card);
    await tap(card);
    await wait(400);
    check((await chosen()) !== null && !(await boardOpen()) && !(await sheetOpen()), 'two presses on a card pick it and open no board');
    await page.evaluate(() => window.oldcity2k.builder.pick(null));
    // the tabs below stay in use
    await press('施設');
    await page.locator('[data-help]').first().tap();
    await wait(300);
    await press('交通');
    check(!(await boardOpen()) && (await title()) === '交通', 'another tab closes the board and opens its cards');
    await page.locator('[data-help="72"]').tap();
    await wait(300);
    await press('交通');
    check(!(await boardOpen()) && !(await sheetOpen()), 'the same tab closes both');

    // ---- what the lines say about the heights of a range ----
    if (name === '393x852') {
      const moved = await page.evaluate(() => {
        const { engine } = window.oldcity2k;
        const ground = (x, y) => { const { ground, altitude } = engine.query(x, y); return `${ground} ${altitude}`; };
        const flat = (x, y, edge) => Array.from({ length: (edge + 8) ** 2 }, (_, at) => ground(x - 4 + Math.floor(at / (edge + 8)), y - 4 + (at % (edge + 8)))).every((one) => one === ground(x, y));
        const height = (place) => { const own = engine.plan(2, place, place).tiles.find(({ x, y }) => x === place.x && y === place.y); return own.value - Number(own.mark === 1); };
        const list = { one: [], range: [], up: [], upRange: [] };
        for (let x = 6; x < 110; x += 3) for (let y = 6; y < 110; y += 3) {
          const place = { x, y };
          for (const [tool, edge, key] of [[3, 1, 'one'], [3, 2, 'range'], [3, 3, 'range'], [2, 1, 'up'], [2, 7, 'upRange']]) {
            if (tool === 3 && !flat(x, y, edge)) continue;
            const plan = engine.plan(tool, place, { x: x + edge - 1, y: y + edge - 1 });
            if (plan.state !== 1) continue;
            for (const tile of plan.tiles.filter((tile) => tile.mark === 1 && tile.x >= x && tile.x < x + edge && tile.y >= y && tile.y < y + edge)) list[key].push(tile.value - height(tile));
          }
        }
        return Object.fromEntries(Object.entries(list).map(([key, values]) => [key, [values.length, Math.min(...values), Math.max(...values)]]));
      });
      check(moved.one[0] > 0 && moved.one[1] === -1 && moved.one[2] === -1 && moved.range[0] > 0 && moved.range[2] <= -2 && moved.up[0] > 0 && moved.up[1] === 1 && moved.up[2] === 1 && moved.upRange[2] >= 2, `raise and lower, [tiles, least, most]: ${JSON.stringify(moved)}`);
    }

    // ---- tools that the city does not have, and another cost ----
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const own = engine.tools.bind(engine);
      engine.tools = () => own().map((tool) => (tool.tool === 42 || tool.tool === 65 || tool.tool === 60 ? { ...tool, available: 0 } : tool.tool === 41 ? { ...tool, cost: 12345, output: 678 } : tool));
    });
    for (const [category, tool, text] of [['施設', 60, '人口が増えて'], ['施設', 65, '発明される'], ['電気水道', 42, '核施設の禁止']]) {
      await press(category);
      await page.locator(`[data-help="${tool}"]`).tap();
      await wait(300);
      const now = await read();
      const faulty = await faults();
      check(now.missing.includes(text) && !now.use && now.lines.length > 2 && now.whole && now.part <= MOST && faulty.length === 0, `without ${tool}: ${now.missing} (${now.part.toFixed(3)} of the page, ${now.seen} for the lines) ${faulty.join(' | ')}`);
      if (tool === 42) await shot('missing');
      await tap(await middle('#board-foot .primary'));
      await wait(200);
      check((await boardOpen()) && (await chosen()) === null, `without ${tool}: its button does nothing`);
      await press('説明を閉じる');
      // its card only tells why
      await page.locator(`[data-tool="${tool}"]`).scrollIntoViewIfNeeded();
      await wait(300);
      await tap(await middle(`[data-tool="${tool}"]`));
      await wait(100);
      check((await chosen()) === null && (await sheetOpen()) && !(await boardOpen()), `without ${tool}: its card picks nothing`);
      await press('閉じる');
    }
    await press('電気水道');
    await page.locator('[data-help="41"]').tap();
    await wait(200);
    check(same((await read()).rows, { 費用: '$12,345', 大きさ: '4×4マス', 最大出力: '678MW' }), 'the board reads the cost and the output of the city');
    await press('説明を閉じる');
    await press('閉じる');

    // ---- the terrain editor ----
    await press('メニュー');
    await press('新しい都市');
    await wait(1500);
    await press('地形を直す');
    await wait(1200);
    const land = await page.evaluate(() => window.oldcity2k.engine.landTools());
    const wrong = { lines: [], rows: [], fit: [], dock: [] };
    for (const { tool, widestBrush, mostLevels, hasDensity } of land) {
      await page.locator(`[data-land="${tool}"]`).tap();
      await wait(300);
      const faultyDock = await faults();
      if (faultyDock.length) wrong.dock.push(`${tool}: ${faultyDock.join(' | ')}`);
      if (tool === 13) await shot('land-dock');
      await page.locator('#dock .help').tap();
      // until the board stands still: Playwright scrolls the page to a part that moves
      await wait(300);
      const now = await read();
      const own = known[`地形 ${tool}`];
      if (!own || !same(now.lines, own.lines) || now.lines.length < 3 || now.title !== own.name || now.use !== null || !now.whole || now.part > MOST) wrong.lines.push(tool);
      const rows = { 費用: '無料', ...(widestBrush && { 筆の幅: `1〜${widestBrush}マス` }), ...(mostLevels && { 段数: `1〜${mostLevels}段` }), ...(hasDensity && { 密度: '50〜150%' }) };
      if (!same(now.rows, rows)) wrong.rows.push(`${tool} ${JSON.stringify(now.rows)}`);
      const faulty = await faults();
      if (faulty.length) wrong.fit.push(`${tool}: ${faulty.join(' | ')}`);
      await shot(`land-${tool}`);
      if (tool % 2) await press('説明を閉じる');
      else await tap([60, 200]);
      await wait(100);
      if ((await chosen()) !== tool || (await boardOpen()) || (await sheetOpen())) wrong.lines.push(`close ${tool}`);
    }
    await page.locator('#dock .help').tap();
    await wait(200);
    await page.locator('[data-land="2"]').tap();
    await wait(200);
    check(!(await boardOpen()) && (await chosen()) === 2, 'another tool of the terrain editor closes the board');
    // The help button comes back where 確定 was, and the browser can send it the click of
    // that press: a click opens the board only if the finger came down on the button.
    await page.locator('[data-land="2"]').tap();
    await wait(300);
    await page.evaluate(() => document.querySelector('#dock .help').dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true })));
    await wait(200);
    check(!(await boardOpen()), 'a click that began on another button opens no board');
    check(land.length === 10 && wrong.lines.length === 0, `the ${land.length} tools of the terrain editor have the lines of the record ${wrong.lines}`);
    check(wrong.rows.length === 0, `their numbers are those of the engine ${wrong.rows}`);
    check(wrong.fit.length === 0 && wrong.dock.length === 0, `their boards and strips fit ${wrong.fit.join(' // ')} ${wrong.dock.join(' // ')}`);
    check((await page.evaluate(() => document.querySelector('#game').scrollTop)) === 0, 'the page itself did not scroll');
    await context.close();
  }
  await browser.close();
  server.close();
  console.log(problems.length ? `\n${problems.length} problems:\n${problems.join('\n')}` : '\nno problems');
  process.exitCode = problems.length ? 1 : 0;
})();
