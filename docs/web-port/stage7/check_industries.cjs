// The boards that explain the taxes of the industries, on the page of web/dist in headless Chrome
// as an iPhone with touch. Refer to ../stage7-industries.md.
//
// node check_industries.cjs <web/dist> <output folder for the screenshots> <stage7-industries.md> <demand.rs>
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, record, demand] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);

/** The names, lines and sources of the record: the industries by their number, and the whole page. */
function readRecord() {
  const known = { industries: [], whole: null };
  let own = null;
  for (const line of fs.readFileSync(record, 'utf8').split('\n')) {
    const title = line.match(/^### (.+)\((\d+|全体)\)$/);
    if (title) {
      own = { name: title[1], lines: [], sources: [] };
      if (title[2] === '全体') known.whole = own;
      else known.industries[title[2]] = own;
    } else if (line.startsWith('#')) own = null;
    else if (own && line.startsWith('| ') && !line.startsWith('| 文 ')) {
      const [text, source] = line.slice(2, -2).split(' | ');
      own.lines.push(text);
      own.sources.push(source);
    }
  }
  return known;
}

/** The numbers of the lines, from the tables of the simulation. */
function readDemand() {
  const code = fs.readFileSync(demand, 'utf8');
  const list = (name) => JSON.parse(`[${code.match(new RegExp(`const ${name}[^=]*= \\[([^;]*?),?\\s*\\];`))[1].replace(/,(\s*)\]/g, '$1]')}]`);
  return { eras: list('WORLD_DEMAND'), polluting: list('POLLUTING_INDUSTRIES'), middle: list('MID_EQ_INDUSTRIES'), high: list('HIGH_EQ_INDUSTRIES') };
}

const PAGES = [
  ['393x852', { width: 393, height: 852 }, 3, 'smooth'],
  ['393x852-dots', { width: 393, height: 852 }, 3, 'pixel'],
  ['375x667', { width: 375, height: 667 }, 2, 'smooth'],
  ['375x667-dots', { width: 375, height: 667 }, 2, 'pixel'],
];
const SHOTS = {
  '393x852': ['page', 'whole', 'board-0', 'board-9', 'empty'],
  '393x852-dots': ['page'],
  '375x667': ['note', 'board-4'],
  '375x667-dots': ['page', 'whole', 'board-5'],
};
const COUNT = 11;
const MOST = 0.45;

(async () => {
  const known = readRecord();
  const boards = [...known.industries, known.whole];
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };
  check(known.industries.length === COUNT && boards.every((own) => own && own.lines.length > 0 && own.sources.every((source) => /:\d/.test(source ?? ''))), `the record has ${known.industries.length} industries and the page, and a source for each line`);
  const { eras, polluting, middle, high } = readDemand();
  const wrongFacts = known.industries.flatMap(({ lines }, at) => {
    const text = lines.join('\n');
    const own = eras.map((values) => values[at]);
    const era = own.every((value) => value === own[0]) ? `どの年代でも${own[0]}です` : `1900年に${own[0]}、1950年に${own[1]}、2000年に${own[2]}、2050年に${own[3]}、2100年からは${own[4]}です`;
    const education = high.includes(at) ? '131以上では20%高くし、59以下では20%低くします' : middle.includes(at) ? '131以上では、高くしません' : '';
    const right = text.includes(era) && text.includes('4つの産業の1つです') === polluting.includes(at) && (education ? text.includes(education) : !text.includes('教育')) && text.includes('前の月より増えた') === (at === 4);
    return right ? [] : [at];
  });
  check(eras.length === 5 && wrongFacts.length === 0, `the lines have the numbers of demand.rs ${wrongFacts}`);
  check(polluting.every((at) => known.whole.lines[5].includes(`「${known.industries[at].name}」`)), 'the page names the industries that demand.rs counts for the pollution');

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
      await page.screenshot({ path: path.join(output, `ind-${name}-${what}.png`) });
    };
    const state = () => page.evaluate(() => window.oldcity2k.engine.industries());
    const title = async () => ((await page.locator('#sheet.open').count()) ? page.locator('#sheet h2').innerText() : '');
    const boardOpen = () => page.locator('#board').isVisible();
    const scrolled = () => page.evaluate(() => document.querySelector('#sheet-body').scrollTop);
    const sign = (at) => page.getByRole('button', { name: `${boards[at].name}の説明`, exact: true });
    const middleOf = (part) => part.evaluate((part) => { part.scrollIntoView({ block: 'center' }); const { left, top, width, height } = part.getBoundingClientRect(); return [left + width / 2, top + height / 2]; });
    const tap = ([x, y]) => page.touchscreen.tap(x, y);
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
        // no letter, no bar and no button of the tax lies under the part of a sign that takes a press
        const signs = open ? [] : [...document.querySelectorAll('.industry, .sign-note')].filter((row) => {
          const press = row.querySelector('.corner').getBoundingClientRect();
          const letters = [...row.querySelectorAll('b, .amount, .demand, .note, .industry-tax span')].flatMap(lines);
          return [...letters, ...[...row.querySelectorAll('.industry-tax button')].map((part) => part.getBoundingClientRect())].some((one) => covers(one, press));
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
    const expected = (at, { taxRate, items }) => {
      const whole = items.reduce((sum, { share }) => sum + share, 0);
      const part = (share) => `${(whole ? (share * 100) / whole : 0).toFixed(1)}%`;
      if (at < COUNT) return [['割合', part(items[at].share)], ['国の需要', String(items[at].demand)], ['税', `${items[at].tax}%`]];
      return [['工業全体の税', `${taxRate}%`], ['公害の4産業', part(polluting.reduce((sum, own) => sum + items[own].share, 0))], ['一番多い割合', part(Math.max(...items.map(({ share }) => share)))]];
    };
    const openPage = async () => {
      await page.locator('.tab').last().tap();
      await wait(300);
      await page.locator('.menu-entry[data-page="industries"]').tap();
      await wait(400);
    };

    await press('見本の都市で始める');
    await wait(700);
    await page.evaluate(() => window.oldcity2k.engine.setSpeed(1));
    await openPage();
    await shot('page');
    const wrong = await faults();
    check(wrong.length === 0, `the page fits ${wrong.join(' | ')}`);

    // ---- the signs ----
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('.industry, .sign-note')].map((row) => {
        row.scrollIntoView({ block: 'center' });
        const sign = row.querySelector('.corner');
        const place = sign.getBoundingClientRect();
        const at = (x, y) => document.elementFromPoint(x, y)?.closest('button');
        const hits = [[place.left + 1, place.top + 1], [place.right - 1, place.bottom - 1], [place.left + 16, place.top + 16]].every(([x, y]) => at(x, y) === sign);
        // how far the buttons of this tax are
        const gaps = [...row.querySelectorAll('.industry-tax button')].map((part) => { const box = part.getBoundingClientRect(); return Math.hypot(Math.max(0, box.left - place.right), Math.max(0, box.top - place.bottom)); });
        const before = row.getBoundingClientRect().height;
        sign.hidden = true;
        sign.style.display = 'none';
        const plain = row.getBoundingClientRect().height;
        sign.hidden = false;
        sign.style.display = '';
        return { name: row.querySelector('b')?.textContent, label: sign.ariaLabel, left: place.left, press: [place.width, place.height, sign.firstElementChild.getBoundingClientRect().width], hits, gap: Math.min(...gaps), before, plain };
      }),
    );
    check(rows.length === COUNT + 1 && rows.every((one, at) => one.label === `${boards[at].name}の説明` && (at === COUNT || one.name === boards[at].name)), `${rows.length} signs with their names`);
    check(rows.every(({ press, hits }) => same(press, [32, 32, 18]) && hits), 'each sign takes a press on 32 x 32 pixels');
    const own = rows.slice(0, COUNT);
    check(own.every(({ gap, left }) => gap >= 44 && Math.abs(left - own[0].left) < 0.5), `the signs stand in one column, at least ${Math.round(Math.min(...own.map(({ gap }) => gap)))} pixels from the buttons of the tax`);
    check(own.every(({ before, plain }) => before === plain), `the rows are as high as without the signs: ${own[0].before}`);
    await middleOf(page.locator('.sign-note'));
    await shot('note');

    // ---- each board ----
    const now = await state();
    const bad = { lines: [], values: [], fit: [], high: [], ends: [], closed: [] };
    const parts = [];
    for (let at = 0; at <= COUNT; at++) {
      await middleOf(sign(at));
      const top = await scrolled();
      await sign(at).tap();
      await wait(300);
      const seen = await read();
      if (!same(seen.lines, boards[at].lines) || seen.title !== boards[at].name || seen.label !== boards[at].name || seen.foot) bad.lines.push(at);
      if (!same(seen.rows, expected(at, now))) bad.values.push(`${at} ${JSON.stringify(seen.rows)}`);
      if (seen.part > MOST) bad.high.push(`${at} ${seen.part}`);
      if (!seen.whole) bad.ends.push(at);
      parts.push(seen.part);
      const faulty = await faults();
      if (faulty.length) bad.fit.push(`${at}: ${faulty.join(' | ')}`);
      await shot(at === COUNT ? 'whole' : `board-${at}`);
      const way = at % 3;
      if (way === 0) await page.locator('#board-close').tap();
      else await tap(way === 1 ? [60, 200] : [size.width / 2, (await page.locator('#board').boundingBox()).y - 8]);
      await wait(300);
      if ((await boardOpen()) || (await title()) !== '産業' || Math.abs((await scrolled()) - top) > 1) bad.closed.push(at);
    }
    check(bad.lines.length === 0, `each board has the name and the lines of the record, and no button ${bad.lines}`);
    check(bad.values.length === 0, `the numbers are those of the engine ${bad.values}`);
    check(bad.high.length === 0, `no board takes more than ${MOST} of the page: ${Math.min(...parts).toFixed(3)} to ${Math.max(...parts).toFixed(3)} ${bad.high}`);
    check(bad.ends.length === 0, `the lines scroll to their end, and fade before it ${bad.ends}`);
    check(bad.fit.length === 0, `every board fits ${bad.fit.join(' // ')}`);
    check(bad.closed.length === 0, `the button and a press beside the board close only the board ${bad.closed}`);
    check(same(await state(), now), 'no sign changes a tax');

    // ---- the buttons of the taxes ----
    const turned = [];
    for (let at = 0; at < COUNT; at++) {
      for (const [label, by] of [['上げる', 1], ['下げる', 0]]) {
        await tap(await middleOf(page.getByRole('button', { name: `${boards[at].name}の税を${label}`, exact: true })));
        // the other button comes under the finger: longer than the guard waits
        await wait(300);
        const tax = now.items[at].tax + by;
        if ((await state()).items[at].tax !== tax || (await page.locator(`[data-industry="${at}"] output`).textContent()) !== `${tax}%` || (await boardOpen())) turned.push(at);
      }
    }
    check(turned.length === 0 && same(await state(), now), `each button changes its tax by 1, and opens no board ${turned}`);
    await tap(await middleOf(page.getByRole('button', { name: `${boards[2].name}の税を上げる`, exact: true })));
    await wait(300);
    await sign(2).tap();
    await wait(300);
    check((await read()).rows[2][1] === `${now.items[2].tax + 1}%`, 'the board tells the new tax');

    // ---- an open board follows the city ----
    await press('説明を閉じる');
    await press('速さを選ぶ');
    await press('最速');
    await openPage();
    for (const [at, cell, text] of [[3, 1, '77'], [COUNT, 0, '13%']]) {
      await sign(at).tap();
      await page.evaluate(() => {
        const { engine } = window.oldcity2k;
        const real = Object.getPrototypeOf(engine).industries;
        engine.industries = () => { const now = real.call(engine); now.items[3].demand = 77; now.taxRate = 13; return now; };
      });
      const follows = await page.waitForFunction(([cell, text]) => document.querySelectorAll('#board dd')[cell].textContent === text, [cell, text], { timeout: 20000 }).then(() => true, () => false);
      await page.evaluate(() => delete window.oldcity2k.engine.industries);
      check(follows && (await boardOpen()), `the next month writes the open board of ${boards[at].name} again`);
      await press('説明を閉じる');
    }
    await page.evaluate(() => window.oldcity2k.engine.setSpeed(1));

    // ---- quick presses ----
    const kept = (await state()).items.map(({ tax }) => tax);
    for (const gap of [0, 60, 150]) {
      const place = await middleOf(sign(6));
      await tap(place);
      await wait(gap);
      await tap(place);
      await wait(400);
      check((await title()) === '産業' && same((await state()).items.map(({ tax }) => tax), kept), `two presses on a sign, ${gap} ms between them, change no tax (the board is ${(await boardOpen()) ? 'open' : 'closed'})`);
      if (await boardOpen()) await press('説明を閉じる');
      await wait(300);
    }
    // a button of a tax lies under the dark part beside the board
    const plus = page.getByRole('button', { name: `${boards[5].name}の税を上げる`, exact: true });
    await middleOf(sign(5));
    await plus.evaluate((part) => { document.querySelector('#sheet-body').scrollTop += part.getBoundingClientRect().top - innerHeight * 0.35; });
    await wait(300);
    const under = await plus.evaluate((part) => { const { left, top, width, height } = part.getBoundingClientRect(); return [left + width / 2, top + height / 2]; });
    await sign(5).tap();
    await wait(400);
    const dark = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, under);
    await tap(under);
    await tap(under);
    await wait(300);
    check(dark === 'shade' && !(await boardOpen()) && (await title()) === '産業' && same((await state()).items.map(({ tax }) => tax), kept), `two presses on the dark part over a button close the board and change no tax (${dark})`);
    await tap(under);
    await wait(200);
    check((await state()).items[5].tax === kept[5] + 1, 'the next press changes the tax');

    // ---- a city without industry ----
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const real = Object.getPrototypeOf(engine).industries;
      engine.industries = () => { const now = real.call(engine); now.items.forEach((item) => (item.share = 0)); return now; };
    });
    await press('閉じる');
    await openPage();
    check((await page.locator('#sheet-body').innerText()).includes('まだ工業がありません'), 'without industry the page says so');
    await sign(COUNT).tap();
    await wait(300);
    const empty = await read();
    const faulty = await faults();
    check(same(empty.lines, known.whole.lines) && same(empty.rows, [['工業全体の税', `${now.taxRate}%`], ['公害の4産業', '0.0%'], ['一番多い割合', '0.0%']]) && faulty.length === 0, `and explains the taxes ${faulty.join(' | ')}`);
    await shot('empty');
    await press('説明を閉じる');
    check((await title()) === '産業' && !(await boardOpen()), 'and its board closes alone');
    await context.close();
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.log(`problem: ${problem}`));
  console.log(problems.length ? `${problems.length} problems` : 'no problems');
  process.exit(problems.length ? 1 : 0);
})();
