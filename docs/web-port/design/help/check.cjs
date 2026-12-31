// The sample of the ways to show the explanation of a tool, in headless Chrome as an iPhone
// with touch. It writes the screenshots into ./shots. Refer to README.md.
//
// NODE_PATH=$(npm root -g) node docs/web-port/design/help/check.cjs
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '../../../..');
const SHOTS = path.join(__dirname, 'shots');
const PLANS = ['今', '案1', '案2', '案3', '案4'];
const [NOW, HOLD, AFTER, SWITCH, CORNER] = [0, 1, 2, 3, 4];
const SIZES = [[393, 852], [375, 667]];
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

/** The lines of each tool in the record of web/src/help-texts.ts, by its number. */
function readRecord() {
  const known = {};
  let own = null;
  for (const line of fs.readFileSync(path.join(ROOT, 'docs/web-port/stage7.md'), 'utf8').split('\n')) {
    const title = line.match(/^#### .+\((-?\d+)\)$/);
    if (title) known[title[1]] = own = [];
    else if (line.startsWith('#')) own = null;
    else if (own && line.startsWith('| ') && !line.startsWith('| 文 ')) own.push(line.slice(2, -2).split(' | ')[0]);
  }
  return known;
}

(async () => {
  const record = readRecord();
  const { CATEGORIES } = await import(pathToFileURL(path.join(ROOT, 'web/src/catalog.ts')));
  const categories = CATEGORIES.filter(({ name }) => name === '交通' || name === '施設');
  const cardsOf = ({ groups }) => groups.flatMap(({ tools }) => tools);
  fs.mkdirSync(SHOTS, { recursive: true });

  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };

  for (const [width, height] of SIZES) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const noise = [];
    const outside = [];
    page.on('console', (message) => noise.push(message.text()));
    page.on('pageerror', (error) => noise.push(error.message));
    page.on('request', (request) => !/^(file|data):/.test(request.url()) && outside.push(request.url()));
    await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href);
    const touch = await context.newCDPSession(page);

    const shot = async (at, what) => {
      await wait(350);
      await page.screenshot({ path: path.join(SHOTS, `${width}x${height}-${at === NOW ? 'now' : `plan${at}`}-${what}.png`) });
    };
    const tab = async (name) => {
      const button = page.locator('#tools .tab', { hasText: name });
      if (!(await button.evaluate((part) => part.classList.contains('open')))) await button.tap();
      await wait(260);
    };
    const card = (tool) => page.locator(`.tool[data-tool="${tool}"]`);
    /** A finger on a part of the page: down, some moves, a while, and up. */
    const finger = async (part, { time = 0, by = 0 } = {}) => {
      await part.evaluate((own) => own.scrollIntoView({ block: 'center' }));
      const { x, y, width: w, height: h } = await part.boundingBox();
      const point = [{ x: x + w / 2, y: y + h / 2 }];
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
      for (let step = 1; step <= 5 && by; step++) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point[0].x, y: point[0].y + (by * step) / 5 }] });
        await wait(16);
      }
      await wait(time);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(60);
    };
    const chosen = () => page.evaluate(() => (find('#dock').hidden ? null : chosen.tool));
    const sheetOpen = () => page.evaluate(() => find('#sheet').classList.contains('open'));

    /** Open the explanation of a tool in the way of the plan, from the open sheet of its cards. */
    const explain = async (at, tool) => {
      if (at === NOW || at === CORNER) await page.locator(`[data-help="${tool}"]`).tap();
      if (at === HOLD) await finger(card(tool), { time: 480 });
      if (at === AFTER) {
        await card(tool).tap();
        await page.locator('.dock-help').tap();
      }
      if (at === SWITCH) {
        const toggle = page.locator('#sheet-aside button');
        if ((await toggle.getAttribute('aria-pressed')) === 'false') await toggle.tap();
        await card(tool).tap();
      }
      await wait(at === SWITCH ? 60 : 200);
    };
    const read = () =>
      page.evaluate(() => {
        const box = find('#board') ?? find('#sheet.open .in-place') ?? (find('#sheet.open .help-lines') && find('#sheet'));
        if (!box) return null;
        const texts = (selector) => [...box.querySelectorAll(selector)].map((part) => part.textContent);
        return { title: box.querySelector('h2')?.textContent ?? null, lines: texts('li'), values: texts('dd'), part: box.getBoundingClientRect().height / find('#game').offsetHeight, use: texts('.primary').join() };
      });
    /** Texts that are cut, and parts beside the screen. */
    const faults = () =>
      page.evaluate(() => {
        const shown = [...document.querySelectorAll('#strip *, #game *')].filter((part) => part.getClientRects().length > 0 && getComputedStyle(part).visibility === 'visible' && !part.closest('[inert], svg'));
        const cut = shown.filter((part) => part.textContent.trim() && part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1 && part.id !== 'game').map((part) => `cut: ${part.className || part.id} ${part.textContent.slice(0, 20)}`);
        const beside = shown.filter((part) => { const { left, right, width } = part.getBoundingClientRect(); return width > 0 && (left < -1 || right > innerWidth + 1); }).map((part) => `beside: ${part.className || part.id}`);
        const small = shown.filter((part) => part.matches('#game button:not(.corner)') && Math.min(part.offsetWidth, part.offsetHeight) < 44).map((part) => `small: ${part.textContent || part.ariaLabel}`);
        return [...cut, ...beside, ...small];
      });

    for (const [at, plan] of PLANS.entries()) {
      where = `${width}x${height} ${plan}`;
      await page.locator('#strip button', { hasText: plan }).tap();
      await tab('交通');
      if (at === SWITCH) await page.locator('#sheet-aside button').tap();
      await shot(at, 'cards');
      if (at === SWITCH) await page.locator('#sheet-aside button').tap();
      const sizes = await page.evaluate(() => ({ body: find('#sheet-body').scrollHeight, sheet: find('#sheet').offsetHeight }));
      console.log(`     ${where} the cards of 交通 are ${sizes.body}px high, the sheet ${sizes.sheet}px`);

      const bad = { missing: [], texts: [], fit: [], high: [] };
      let highest = 0;
      for (const category of categories) {
        await tab(category.name);
        const shownCards = await page.locator('#sheet .tool').evaluateAll((parts) => parts.map((part) => [Number(part.dataset.tool), part.querySelector('b').textContent]));
        const wanted = cardsOf(category).map(({ tool, name }) => [tool, name]);
        check(JSON.stringify(shownCards) === JSON.stringify(wanted), `${category.name}: the ${wanted.length} cards of the catalog in their order`);
        bad.fit.push(...(await faults()));
        for (const { tool, name } of cardsOf(category)) {
          await tab(category.name);
          await explain(at, tool);
          const seen = await read();
          if (!seen) {
            bad.missing.push(name);
            continue;
          }
          if (JSON.stringify(seen.lines) !== JSON.stringify(record[tool]) || (seen.title !== null && seen.title !== name) || seen.values.length !== 2) bad.texts.push(name);
          bad.fit.push(...(await faults()).map((text) => `${name} ${text}`));
          highest = Math.max(highest, seen.part);
          if (at !== NOW && at !== SWITCH && seen.part > 0.4501) bad.high.push(name);
          if (tool === 72 || tool === 158) await shot(at, tool === 72 ? 'road' : 'hospital');

          if (at === NOW) await page.locator('#sheet-back').tap();
          else if (at === SWITCH) await card(tool).tap();
          else await page.locator('#board header button').tap();
          await wait(40);
          if (await read()) bad.missing.push(`${name} stays open`);
        }
      }
      check(bad.missing.length === 0, `each card opens its explanation and it closes again ${bad.missing}`);
      check(bad.texts.length === 0, `the texts are those of web/src/help-texts.ts ${bad.texts}`);
      check(bad.fit.length === 0, `no text is cut ${[...new Set(bad.fit)].slice(0, 8).join(' / ')}`);
      if (at !== NOW && at !== SWITCH) check(bad.high.length === 0, `the board is at most 45% of the screen (${Math.round(highest * 100)}%) ${bad.high}`);

      // the tool can be used from there
      await page.locator('#strip button', { hasText: plan }).tap();
      await tab('施設');
      await explain(at, 158);
      if (at === AFTER) check((await chosen()) === 158 && !(await sheetOpen()) && (await read()).use === '', 'the strip has the tool, and the board no button');
      else {
        await page.locator('.primary:visible', { hasText: 'この道具を使う' }).tap();
        await wait(300);
        check((await chosen()) === 158 && !(await sheetOpen()) && !(await read()), '「この道具を使う」 takes the tool and closes the sheet');
      }
      await page.locator('#dock .ghost').tap();
      check((await chosen()) === null && !(await read()), '「やめる」 leaves the tool');

      // a short press takes the tool as before
      await tab('交通');
      await finger(card(76));
      check((await chosen()) === 76 && !(await read()), 'a short press takes the tool');
      await page.locator('#dock .ghost').tap();

      if (at === HOLD) {
        await tab('交通');
        await finger(card(76), { time: 480 });
        check((await chosen()) === null && (await read())?.title === 'バス停', 'a long press takes no tool when the finger leaves');
        await page.touchscreen.tap(width / 2, 70);
        check(!(await read()) && (await sheetOpen()), 'a press beside the board closes only the board');
        await finger(card(84), { time: 500, by: -60 });
        check((await chosen()) === null && !(await read()), 'a finger that scrolls opens nothing and takes nothing');
      }
      if (at === SWITCH) {
        await tab('交通');
        await explain(at, 72);
        await card(76).tap();
        check((await page.locator('.in-place').count()) === 1 && (await read()).lines.join() === record[76].join(), 'another card takes the place of the explanation');
        await page.locator('#sheet-close').tap();
        await tab('交通');
        check((await page.locator('#sheet-aside button').getAttribute('aria-pressed')) === 'false', 'the switch is off after the sheet was closed');
      }
    }
    where = `${width}x${height}`;
    check(noise.length === 0, `the console is empty ${noise}`);
    check(outside.length === 0, `no request leaves the file ${outside}`);
    await context.close();
  }
  await browser.close();
  console.log(problems.length ? `${problems.length} problems` : 'all checks pass');
  process.exitCode = problems.length ? 1 : 0;
})();
