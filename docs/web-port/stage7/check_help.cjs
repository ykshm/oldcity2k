// The pages that explain the tools, on the page of web/dist in headless Chrome as an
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
  '393x852': ['cards-交通', 'tool-72', 'tool-42', 'land-15'],
  '375x667-dots': ['cards-区画', 'tool-156', 'land-dock'],
  '375x667': ['missing'],
};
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
    /** What is cut, beside the screen, too small for a finger, or over another part. */
    const faults = () =>
      page.evaluate(() => {
        const shown = (part) => part.getClientRects().length > 0 && getComputedStyle(part).visibility === 'visible' && !part.closest('[inert]');
        const parts = [...document.querySelectorAll('#game *')].filter(shown);
        const wide = parts.filter((part) => part.textContent.trim() && part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1).map((part) => `cut: ${part.textContent.slice(0, 20)}`);
        const beside = parts.filter((part) => { const { left, right, width } = part.getBoundingClientRect(); return width > 0 && (left < -1 || right > innerWidth + 1); }).map((part) => `beside: ${part.className}`);
        const small = parts.filter((part) => part.matches('button') && Math.min(part.offsetWidth, part.offsetHeight) < 44).map((part) => `small: ${part.textContent || part.ariaLabel}`);
        const boxes = [...document.querySelectorAll('#sheet.open :is(.tool, .help, dt, dd, li, .query-art, .help-missing, h3, #sheet-foot, .land-dock > .dock-row > *)')].filter(shown).filter((part) => part.id !== 'sheet-foot').map((part) => [part.className || part.textContent.slice(0, 12), part.getBoundingClientRect()]);
        const over = boxes.flatMap(([a, one], at) => boxes.slice(at + 1).filter(([, other]) => one.left < other.right - 0.5 && other.left < one.right - 0.5 && one.top < other.bottom - 0.5 && other.top < one.bottom - 0.5).map(([b]) => `${a} over ${b}`));
        return [...wide, ...beside, ...small, ...over];
      });
    const read = () =>
      page.evaluate(() => {
        const texts = (selector) => [...document.querySelectorAll(selector)].map((part) => part.textContent);
        const labels = texts('#sheet dt');
        return { rows: Object.fromEntries(texts('#sheet dd').map((value, at) => [labels[at], value])), lines: texts('#sheet .help-lines li'), missing: texts('.help-missing')[0] ?? '', use: !document.querySelector('#sheet-foot .primary').disabled, art: document.querySelector('.query-art canvas, .query-art svg, .query-art img') !== null };
      });
    const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
    /** The numbers that the page must show, straight from the engine. */
    const expected = ({ tool, shape, size, cost, output }) => {
      const money = `$${cost.toLocaleString('en-US')}`;
      const rows = { 費用: cost === 0 ? '無料' : tool === 73 ? `${money}/区間` : shape === 0 ? money : `${money}/マス`, 大きさ: `${size === 1 ? '1マス' : `${size}×${size}マス`}${shape === 0 ? '' : 'ごと'}` };
      if (output) rows['最大出力'] = `${output.toLocaleString('en-US')}MW`;
      return rows;
    };

    await press('見本の都市で始める');
    await wait(700);
    if (await page.getByRole('button', { name: '止める', exact: true }).isVisible()) await press('止める');
    const tools = await page.evaluate(() => window.oldcity2k.engine.tools());
    tools.push({ tool: -10, shape: 0, size: 1, cost: 0, available: 1, output: 0 });
    const seen = [];
    const bad = { lines: [], values: [], fit: [], picked: [], back: [], art: [] };
    for (const category of CATEGORIES) {
      await press(category);
      const cards = await page.evaluate(() => [...document.querySelectorAll('#sheet [data-tool]')].map((card) => [Number(card.dataset.tool), document.querySelector(`[data-help="${card.dataset.tool}"]`)?.ariaLabel]));
      check(cards.length > 0 && cards.every(([, label]) => label === '説明'), `${category}: each of the ${cards.length} cards has a button`);
      const wrong = await faults();
      check(wrong.length === 0, `${category}: the cards fit ${wrong.join(' | ')}`);
      await shot(`cards-${category}`);
      for (const [tool] of cards) {
        seen.push(tool);
        const facts = tools.find((one) => one.tool === tool);
        const help = page.locator(`[data-help="${tool}"]`);
        await help.scrollIntoViewIfNeeded();
        const top = await page.evaluate(() => document.querySelector('#sheet-body').scrollTop);
        await help.tap();
        await wait(60);
        if ((await chosen()) !== null) bad.picked.push(tool);
        const now = await read();
        const own = known[tool];
        if (!own || !same(now.lines, own.lines) || now.lines.length < 3 || now.lines.length > 8 || (await title()) !== own.name) bad.lines.push(tool);
        if (!same(now.rows, expected(facts)) || now.use !== facts.available > 0 || (now.missing === '') !== facts.available > 0) bad.values.push(`${tool} ${JSON.stringify(now.rows)}`);
        if (!now.art) bad.art.push(tool);
        const faulty = await faults();
        if (faulty.length) bad.fit.push(`${tool}: ${faulty.join(' | ')}`);
        await shot(`tool-${tool}`);
        await page.locator('#sheet-back').tap();
        await wait(60);
        if ((await title()) !== category || Math.abs((await page.evaluate(() => document.querySelector('#sheet-body').scrollTop)) - top) > 1) bad.back.push(tool);
      }
      await press('閉じる');
    }
    check(same([...seen].sort(), tools.map(({ tool }) => tool).filter((tool) => seen.includes(tool)).sort()) && seen.length === Object.keys(known).filter((key) => !key.startsWith('地形')).length, `${seen.length} tools have a page and a record`);
    check(bad.lines.length === 0, `the lines are those of the record, 3 to 8 ${bad.lines}`);
    check(bad.values.length === 0, `the numbers are those of the engine ${bad.values}`);
    check(bad.art.length === 0, `each page has a picture ${bad.art}`);
    check(bad.fit.length === 0, `every page fits ${bad.fit.join(' // ')}`);
    check(bad.picked.length === 0, `the button picks no tool ${bad.picked}`);
    check(bad.back.length === 0, `the arrow goes back to the same place ${bad.back}`);

    // ---- to use a tool: from its card, and from its page ----
    await press('交通');
    await page.locator('[data-tool="72"]').tap();
    await wait(300);
    check((await chosen()) === 72 && !(await page.locator('#sheet.open').count()), 'a tap on the card picks the tool');
    await press('交通');
    await page.locator('[data-help="84"]').tap();
    await wait(200);
    check((await chosen()) === 72, 'the page of another tool leaves the picked one');
    await press('この道具を使う');
    check((await chosen()) === 84 && !(await page.locator('#sheet.open').count()), 'the button of the page picks its tool');
    await page.evaluate(() => window.oldcity2k.builder.pick(null));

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
      check(now.missing.includes(text) && !now.use && now.lines.length > 2 && faulty.length === 0, `without ${tool}: ${now.missing} ${faulty.join(' | ')}`);
      if (tool === 42) await shot('missing');
      await press('閉じる');
    }
    await press('電気水道');
    await page.locator('[data-help="41"]').tap();
    await wait(200);
    check(same((await read()).rows, { 費用: '$12,345', 大きさ: '4×4マス', 最大出力: '678MW' }), 'the page reads the cost and the output of the city');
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
      await wait(120);
      const now = await read();
      const own = known[`地形 ${tool}`];
      if (!own || !same(now.lines, own.lines) || now.lines.length < 3 || (await title()) !== own.name || !now.art) wrong.lines.push(tool);
      const rows = { 費用: '無料', ...(widestBrush && { 筆の幅: `1〜${widestBrush}マス` }), ...(mostLevels && { 段数: `1〜${mostLevels}段` }), ...(hasDensity && { 密度: '50〜150%' }) };
      if (!same(now.rows, rows)) wrong.rows.push(`${tool} ${JSON.stringify(now.rows)}`);
      const faulty = await faults();
      if (faulty.length) wrong.fit.push(`${tool}: ${faulty.join(' | ')}`);
      await shot(`land-${tool}`);
      await press('この道具を使う');
      if ((await chosen()) !== tool || (await page.locator('#sheet.open').count())) wrong.lines.push(`use ${tool}`);
    }
    // The help button comes back where 確定 was, and the browser can send it the click of
    // that press: a click opens the page only if the finger came down on the button.
    await page.locator('[data-land="2"]').tap();
    await wait(300);
    await page.evaluate(() => document.querySelector('#dock .help').dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true })));
    await wait(200);
    check(!(await page.locator('#sheet.open').count()), 'a click that began on another button opens no page');
    check(land.length === 10 && wrong.lines.length === 0, `the ${land.length} tools of the terrain editor have the lines of the record ${wrong.lines}`);
    check(wrong.rows.length === 0, `their numbers are those of the engine ${wrong.rows}`);
    check(wrong.fit.length === 0 && wrong.dock.length === 0, `their pages and strips fit ${wrong.fit.join(' // ')} ${wrong.dock.join(' // ')}`);
    await context.close();
  }
  await browser.close();
  server.close();
  console.log(problems.length ? `\n${problems.length} problems:\n${problems.join('\n')}` : '\nno problems');
  process.exitCode = problems.length ? 1 : 0;
})();
