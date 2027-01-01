// The boards that explain the ordinances, on the page of web/dist in headless Chrome as an
// iPhone with touch. Refer to ../stage7-ordinances.md.
//
// node check_ordinances.cjs <web/dist> <output folder for the screenshots> <stage7-ordinances.md>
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
const money = (value) => `$${Math.abs(value).toLocaleString('en-US')}`;
const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);

/** The names, lines and sources of the record, by the number of the ordinance. */
function readRecord() {
  const known = [];
  let own = null;
  for (const line of fs.readFileSync(record, 'utf8').split('\n')) {
    const title = line.match(/^### (.+)\((\d+)\)$/);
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
  '393x852': ['page', 'board-0', 'board-11', 'question'],
  '393x852-dots': ['board-19'],
  '375x667': ['board-19', 'board-3'],
  '375x667-dots': ['page', 'board-11'],
};
const COUNT = 20;
const FIRST_COST = 4;
const MOST = 0.45;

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
  check(known.length === COUNT && known.every(({ lines, sources }) => lines.length > 0 && sources.every((source) => /:\d/.test(source ?? ''))), `the record has ${known.length} ordinances, and a source for each line`);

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
      if (!SHOTS[name].includes(what)) return;
      await wait(400);
      await page.screenshot({ path: path.join(output, `ord-${name}-${what}.png`) });
    };
    const items = () => page.evaluate(() => window.oldcity2k.engine.ordinances().items);
    const title = async () => ((await page.locator('#sheet.open').count()) ? page.locator('#sheet h2').innerText() : '');
    const boardOpen = () => page.locator('#board').isVisible();
    const scrolled = () => page.evaluate(() => document.querySelector('#sheet-body').scrollTop);
    const row = (ordinance) => page.locator(`[data-ordinance="${ordinance}"]`);
    const sign = (ordinance) => page.getByRole('button', { name: `${known[ordinance].name}の説明`, exact: true });
    const tap = ([x, y]) => page.touchscreen.tap(x, y);
    /** Bring the row to the middle of the sheet, and give the middle of a part of it. */
    const place = (ordinance, selector) =>
      page.evaluate(([ordinance, selector]) => {
        const box = document.querySelector(`[data-ordinance="${ordinance}"]`).parentElement;
        box.scrollIntoView({ block: 'center' });
        const { left, top, width, height } = box.querySelector(selector).getBoundingClientRect();
        return [left + width / 2, top + height / 2];
      }, [ordinance, selector]);
    /** What is cut, beside the screen, too small for a finger, or over another part. */
    const faults = () =>
      page.evaluate(() => {
        const open = !document.querySelector('#board').hidden;
        const shown = (part) => part.getClientRects().length > 0 && getComputedStyle(part).visibility === 'visible' && !part.closest('[inert]');
        const parts = [...document.querySelectorAll('#game *')].filter(shown);
        const wide = parts.filter((part) => part.textContent.trim() && part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1).map((part) => `cut: ${part.textContent.slice(0, 20)}`);
        const beside = parts.filter((part) => { const { left, right, width } = part.getBoundingClientRect(); return width > 0 && (left < -1 || right > innerWidth + 1); }).map((part) => `beside: ${part.className}`);
        const small = parts.filter((part) => part.matches('button:not(#shade, .corner)') && Math.min(part.offsetWidth, part.offsetHeight) < 44).map((part) => `small: ${part.textContent || part.ariaLabel}`);
        const covers = (one, other) => one.left < other.right - 0.5 && other.left < one.right - 0.5 && one.top < other.bottom - 0.5 && other.top < one.bottom - 0.5;
        const lines = (part) => { const range = document.createRange(); range.selectNodeContents(part); return [...range.getClientRects()]; };
        // no letter and no switch lies under the part of a sign that takes a press
        const signs = open ? [] : [...document.querySelectorAll('.sign-row')].filter((row) => {
          const press = row.querySelector('.corner').getBoundingClientRect();
          return [...[...row.querySelectorAll('b, small')].flatMap(lines), row.querySelector('i').getBoundingClientRect()].some((one) => covers(one, press));
        }).map((row) => `under a sign: ${row.textContent}`);
        const texts = open ? [...document.querySelectorAll('#board :is(dt, dd)')] : [];
        const over = texts.flatMap((one, at) => texts.slice(at + 1).filter((other) => covers(one.getBoundingClientRect(), other.getBoundingClientRect())).map((other) => `${one.textContent} over ${other.textContent}`));
        return [...wide, ...beside, ...small, ...signs, ...over];
      });
    const read = () =>
      page.evaluate(() => {
        const texts = (selector) => [...document.querySelectorAll(selector)].map((part) => part.textContent);
        const [board, text] = [document.querySelector('#board'), document.querySelector('#board-text')];
        const follows = text.scrollHeight - text.clientHeight > 4;
        const faint = text.classList.contains('more');
        text.scrollTop = text.scrollHeight;
        const last = text.querySelector('li:last-child').getBoundingClientRect().bottom <= text.getBoundingClientRect().bottom + 0.5;
        text.scrollTop = 0;
        const values = texts('#board dd');
        return { title: board.querySelector('h2').textContent, label: board.getAttribute('aria-label'), rows: texts('#board dt').map((label, at) => [label, values[at]]), lines: texts('#board li'), foot: !document.querySelector('#board-foot').hidden, part: board.offsetHeight / document.querySelector('#game').offsetHeight, seen: text.clientHeight, follows, whole: last && faint === follows };
      });
    /** The rows that the board must show, from the engine. */
    const expected = (ordinance, { enabled, yearly }) => [[ordinance < FIRST_COST ? '年間の収入' : '年間の費用', money(yearly)], ['今', enabled ? '入' : '切']];

    const openList = async () => {
      await page.locator('.tab').last().tap();
      await wait(300);
      await page.locator('.menu-entry[data-page="ordinances"]').tap();
      await wait(400);
    };
    const fastest = async () => {
      await press('速さを選ぶ');
      await press('最速');
    };

    await press('見本の都市で始める');
    await wait(700);
    await page.evaluate(() => window.oldcity2k.engine.setSpeed(1));
    await openList();
    await shot('page');
    const wrong = await faults();
    check(wrong.length === 0, `the page fits ${wrong.join(' | ')}`);

    // ---- the rows: as before, with a sign ----
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('[data-ordinance]')].map((row) => {
        const [sign, own, line] = [row.parentElement.querySelector('.corner'), row.getBoundingClientRect(), row.querySelector('i').getBoundingClientRect()];
        row.scrollIntoView({ block: 'center' });
        const [box, place] = [row.getBoundingClientRect(), sign.getBoundingClientRect()];
        const at = (x, y) => document.elementFromPoint(x, y)?.closest('button');
        const signs = [[place.left + 1, place.top + 1], [place.right - 1, place.bottom - 1], [place.left + 16, place.top + 16]].every(([x, y]) => at(x, y) === sign);
        const rest = [[box.left + 20, box.top + 26], [place.left - 2, place.top + 16], [place.right + 2, place.top + 16], [box.right - 38, box.top + 26], [box.left + box.width / 2, box.top + 26]].every(([x, y]) => at(x, y) === row);
        return { name: row.ariaLabel, label: sign.ariaLabel, switchRight: own.right - line.right, gap: box.right - 62 - place.right, press: [place.width, place.height, sign.firstElementChild.getBoundingClientRect().width], hits: signs && rest && !row.contains(sign), nested: !!row.querySelector('button') };
      }),
    );
    check(rows.length === COUNT && rows.every((one, at) => one.name === known[at].name && one.label === `${known[at].name}の説明`), `${rows.length} rows have a sign with their name`);
    check(rows.every(({ press, hits, nested }) => same(press, [32, 32, 18]) && hits && !nested), 'each sign takes a press on 32 x 32 pixels, and the rest of the row turns the switch');
    check(rows.every(({ switchRight, gap }) => switchRight === 14 && gap >= 22), `the switches end 14 pixels from the edge, and at least ${Math.min(...rows.map(({ gap }) => gap))} lie between them and the signs`);
    // the same rows without the signs, as they were before
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll('#sheet .rows')].map((card) => {
        const plain = card.cloneNode(false);
        plain.append(...[...card.querySelectorAll('.switch-row')].map((row) => row.cloneNode(true)));
        card.after(plain);
        const tall = (list) => [...list.querySelectorAll('.switch-row')].map((row) => row.getBoundingClientRect().height);
        const pair = [tall(card), tall(plain)];
        plain.remove();
        return pair;
      }),
    );
    check(heights.every(([now, before]) => same(now, before)), `the rows are as high as without the signs: ${heights[0][0]}`);

    // ---- each board ----
    const list = await items();
    const bad = { lines: [], values: [], fit: [], high: [], ends: [], closed: [], turned: [], amounts: [] };
    const [parts, views] = [[], []];
    const people = await page.evaluate(() => {
      const { homesTax, commerceTax, industryTax } = window.oldcity2k.engine.budget().items;
      const population = window.oldcity2k.engine.population();
      return { 住宅: homesTax.base, 商業: commerceTax.base, 工業: industryTax.base, 総: population.zones + population.arcologies };
    });
    check(Object.values(people).every((count) => count > 0), `the people that pay: ${JSON.stringify(people)}`);
    for (let ordinance = 0; ordinance < COUNT; ordinance++) {
      await row(ordinance).evaluate((part) => part.scrollIntoView({ block: 'center' }));
      const top = await scrolled();
      await sign(ordinance).tap();
      await wait(300);
      const now = await read();
      const own = known[ordinance];
      if (!same(now.lines, own.lines) || now.title !== own.name || now.label !== own.name || now.foot) bad.lines.push(ordinance);
      if (!same(now.rows, expected(ordinance, list[ordinance]))) bad.values.push(`${ordinance} ${JSON.stringify(now.rows)}`);
      // the first line tells how the amount follows from the people
      const told = now.lines[0].match(/(住宅|商業|工業|総)(?:の)?人口.*?(\d+)人につき、年に\$(\d)の(収入|費用)/);
      const dollars = told ? (people[told[1]] / told[2]) * told[3] * (told[4] === '収入' ? 1 : -1) : 0;
      if (Math.abs(dollars - list[ordinance].yearly) > 1.01 || (!told && ordinance !== 17)) bad.amounts.push(`${ordinance}: ${dollars} and ${list[ordinance].yearly}`);
      if (now.part > MOST) bad.high.push(`${ordinance} ${now.part}`);
      if (!now.whole) bad.ends.push(ordinance);
      parts.push(now.part);
      views.push(now.seen);
      const faulty = await faults();
      if (faulty.length) bad.fit.push(`${ordinance}: ${faulty.join(' | ')}`);
      await shot(`board-${ordinance}`);
      const way = ordinance % 3;
      if (way === 0) await page.locator('#board-close').tap();
      else await tap(way === 1 ? [60, 200] : [size.width / 2, (await page.locator('#board').boundingBox()).y - 8]);
      await wait(300);
      if ((await boardOpen()) || (await title()) !== '条例' || Math.abs((await scrolled()) - top) > 1) bad.closed.push(ordinance);
      if (!same(await items(), list)) bad.turned.push(ordinance);
    }
    check(bad.lines.length === 0, `each board has the name and the lines of the record, and no button ${bad.lines}`);
    check(bad.values.length === 0, `the numbers are those of the engine ${bad.values}`);
    check(bad.amounts.length === 0, `the first line gives the same amount as the engine ${bad.amounts}`);
    check(bad.high.length === 0, `no board takes more than ${MOST} of the page: ${Math.min(...parts).toFixed(3)} to ${Math.max(...parts).toFixed(3)} ${bad.high}`);
    check(bad.ends.length === 0, `the lines scroll to their end, and fade before it. The least height for them is ${Math.min(...views)} ${bad.ends}`);
    check(bad.fit.length === 0, `every board fits ${bad.fit.join(' // ')}`);
    check(bad.closed.length === 0, `the button and a press beside the board close only the board ${bad.closed}`);
    check(bad.turned.length === 0, `no sign turns an ordinance ${bad.turned}`);

    // ---- the switches ----
    const turned = [];
    for (let ordinance = 0; ordinance < COUNT; ordinance++) {
      for (const [selector, on] of [['i', !list[ordinance].enabled], ['b', list[ordinance].enabled]]) {
        await tap(await place(ordinance, `.switch-row ${selector}`));
        await wait(60);
        if ((await items())[ordinance].enabled !== on || (await row(ordinance).getAttribute('aria-checked')) !== String(on) || (await boardOpen())) turned.push(ordinance);
      }
      // the next switch comes to the same place: longer than the guard waits
      await wait(300);
    }
    check(turned.length === 0, `each switch turns its ordinance on and off, and opens no board ${turned}`);
    await wait(300);
    await tap(await place(2, '.switch-row i'));
    await wait(300);
    await sign(2).tap();
    await wait(300);
    check(same((await read()).rows, expected(2, (await items())[2])) && (await items())[2].enabled !== list[2].enabled, `after its switch the board tells the new state: ${JSON.stringify((await read()).rows)}`);

    // ---- an open board follows the city ----
    await press('説明を閉じる');
    await fastest();
    await openList();
    await sign(2).tap();
    await wait(300);
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const own = engine.ordinances.bind(engine);
      engine.ordinances = () => { const now = own(); now.items[2] = { enabled: false, yearly: 1234567 }; return now; };
    });
    await page.waitForFunction(() => document.querySelector('#board dd').textContent === '$1,234,567', null, { timeout: 20000 });
    await page.evaluate(() => { window.oldcity2k.engine.setSpeed(1); delete window.oldcity2k.engine.ordinances; });
    check((await read()).rows[1][1] === '切' && (await boardOpen()), 'the next month writes the open board again');
    await press('説明を閉じる');

    // ---- quick presses ----
    const state = await items();
    await sign(0).tap();
    await wait(300);
    const { x, y, width, height } = await page.locator('#board-close').boundingBox();
    await press('説明を閉じる');
    await wait(300);
    // the sign of a row under the place where the cross of its board will be
    const under = await page.evaluate(([left, top]) => {
      for (const sign of document.querySelectorAll('.corner')) {
        document.querySelector('#sheet-body').scrollTop += sign.getBoundingClientRect().top + 16 - top;
        const box = sign.getBoundingClientRect();
        if (Math.abs(box.top + 16 - top) < 4) return [Math.min(box.right - 2, Math.max(box.left + 2, left)), top];
      }
      return null;
    }, [x + width / 2, y + height / 2]);
    check(under !== null, `a sign comes to the height of the cross: ${under}`);
    for (const gap of [0, 60, 150]) {
      await tap(under);
      await wait(gap);
      await tap(under);
      await wait(400);
      check((await title()) === '条例' && same(await items(), state), `two presses on a sign, ${gap} ms between them, turn nothing (the board is ${(await boardOpen()) ? 'open' : 'closed'})`);
      if (await boardOpen()) await press('説明を閉じる');
      await wait(300);
    }
    // the board goes, and a switch lies under the finger
    await sign(5).tap();
    await wait(400);
    const above = (await page.locator('#board').boundingBox()).y - 60;
    await press('説明を閉じる');
    const target = await page.evaluate((top) => {
      const { left, top: now, width } = document.querySelector('[data-ordinance="5"] i').getBoundingClientRect();
      document.querySelector('#sheet-body').scrollTop += now + 14 - top;
      return [left + width / 2, document.querySelector('[data-ordinance="5"] i').getBoundingClientRect().top + 14];
    }, above);
    await wait(300);
    await sign(5).tap();
    await wait(400);
    const dark = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, target);
    await tap(target);
    await tap(target);
    await wait(300);
    check(dark === 'shade' && !(await boardOpen()) && (await title()) === '条例' && same(await items(), state), `two presses on the dark part over a switch close the board and turn nothing (${dark})`);
    await tap(target);
    await wait(200);
    check((await items())[5].enabled !== state[5].enabled, 'the next press turns the switch');

    // ---- from the question of the year ----
    await press('閉じる');
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      // it asks only when the budget is not automatic
      engine.setBudget(Object.values(engine.budget().items).map(({ rate }) => rate), false);
      engine.allowDisasters(false);
    });
    await fastest();
    await page.waitForFunction(() => window.oldcity2k.status.question === 1 && document.querySelector('#sheet.open.fixed'), null, { timeout: 90000 });
    await wait(500);
    await page.locator('.choice.link', { hasText: '条例' }).tap();
    await wait(400);
    await sign(19).tap();
    await wait(300);
    const asked = await read();
    const faulty = await faults();
    check(same(asked.lines, known[19].lines) && asked.part <= MOST && faulty.length === 0, `the board opens over the question of the year ${faulty.join(' | ')}`);
    await shot('question');
    await tap([60, 200]);
    await wait(300);
    check(!(await boardOpen()) && (await title()) === '条例' && (await page.locator('#sheet.fixed').count()) === 1, 'and closes alone');
    await context.close();
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.log(`problem: ${problem}`));
  console.log(problems.length ? `${problems.length} problems` : 'no problems');
  process.exit(problems.length ? 1 : 0);
})();
