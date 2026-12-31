// Compares the values that stage 6 shows with those of the engine, in headless
// Chrome as an iPhone with touch: the months of the budget, the credit and the
// rates of the bonds, the messages of storms and of a shortage of power, the
// values of the ages, the neighbors, the output of the plants, and the land use.
// Then it compares the new values of the module with the native ones.
// Refer to ../stage6.md.
//
// node check_values.cjs <web/dist> <output folder for the screenshots> <output of `manage_city values`>
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, native] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const number = (value) => value.toLocaleString('en-US');
const dollars = (value) => `${value < 0 ? '-' : ''}$${number(Math.abs(value))}`;
const signed = (value) => (value > 0 ? `+${dollars(value)}` : dollars(value));
const ITEMS = { homesTax: '住宅の税', police: '警察', roads: '道路' };
const USES = ['交通', '電気', '水道', '住宅', '商業', '工業', '港・空港', '教育', '警察・消防・病院', '公園・娯楽', '居住塔'];
/** `PowerPlantDetails` of the upstream game, by the tool. */
const OUTPUTS = { 38: 200, 39: 20, 40: 220, 41: 50, 42: 500, 43: 4, 44: 50, 45: 1600, 46: 2500 };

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

  const openPage = async (size, density, name, font) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    await context.addInitScript((font) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify({ font, meter: false })), font);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`${name} console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`${name} page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`${name} HTTP ${response.status()} ${response.url()}`));
    const ready = () => page.waitForFunction(() => document.documentElement.dataset.state, null, { timeout: 60000 });
    await page.goto(base);
    await ready();
    const own = {
      page,
      context,
      ready,
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(300);
      },
      title: async () => ((await page.locator('#sheet.open').count()) ? page.locator('#sheet h2').textContent() : ''),
      info: async (id) => {
        if (await own.title()) await own.press('閉じる');
        await page.locator('.tab').last().tap();
        await wait(300);
        await page.locator(`.menu-entry[data-page="${id}"]`).tap();
        await wait(450);
      },
      engine: (name, ...values) => page.evaluate(([name, values]) => window.oldcity2k.engine[name](...values), [name, values]),
      status: () => page.evaluate(() => ({ ...window.oldcity2k.status })),
      news: () => page.evaluate(() => window.oldcity2k.news.entries),
      toast: () => page.locator('#toast').textContent(),
      /** Go on for a moment. The button also reads the status of the city again, and the next frame looks at it. */
      moment: async () => {
        await own.press('進める');
        await own.press('止める');
      },
      pause: () => page.evaluate(() => window.oldcity2k.engine.setSpeed(1)),
      /** Let the days pass in one call. */
      days: async (count) => {
        await page.evaluate((count) => {
          const { engine } = window.oldcity2k;
          const end = engine.status().ageInDays + count;
          engine.setSpeed(4);
          for (let turn = 0; turn < 400000 && engine.status().ageInDays < end; turn++) {
            engine.advance(50, performance.now() + turn * 50);
            if (engine.status().question) engine.answer(false);
          }
          engine.setSpeed(1);
        }, count);
        await wait(250);
      },
      /** The rows of the table on the sheet. */
      table: () => page.evaluate(() => [...document.querySelectorAll('#sheet .numbers tbody tr:not(.ahead-head)')].map((row) => [row.classList.contains('ahead'), ...[...row.children].map((cell) => cell.textContent)])),
      sums: () => page.locator('#sheet .sums b').allTextContents(),
      fits: async (what) => {
        const bad = await page.evaluate(() => {
          const shown = (part) => part.offsetParent && part.getBoundingClientRect().width && getComputedStyle(part).visibility === 'visible';
          const seen = [...document.querySelectorAll('button, button *, h1, h2, h3, p, b, small, span, output, dt, dd, th, td, li, input')].filter(shown);
          const cut = seen.filter((part) => part.textContent.trim() && part.clientWidth && part.scrollWidth > part.clientWidth + 1);
          const wide = seen.filter((part) => !part.closest('.chips') && (part.getBoundingClientRect().right > innerWidth + 0.5 || part.getBoundingClientRect().left < -0.5));
          const small = seen.filter((part) => part.matches('button:not(.corner), input') && Math.min(part.offsetWidth, part.offsetHeight) < 44);
          const lines = [...document.querySelectorAll('.rate-head, .sums > div, .facts, .choice.link, .neighbor, .age, .age .amount-bar, .numbers, .bond-rates, .bond-rates li, #sheet-body')].filter((line) => shown(line) && line.scrollWidth > line.clientWidth + 1);
          // the letters of two parts that lie on each other
          const letters = [...document.querySelectorAll('#sheet.open :is(.rate-head, .neighbor, .numbers, .bond-rates, .age, .tool) :is(b, small, span, td, th), #toast *')]
            .filter((part) => shown(part) && [...part.childNodes].some((node) => node.nodeType === 3 && node.data.trim()))
            .map((part) => {
              const range = document.createRange();
              range.selectNodeContents(part);
              return [part, range.getBoundingClientRect()];
            });
          const over = letters.filter(([part, one], at) => letters.some(([other, two], own) => own > at && !part.contains(other) && one.left < two.right - 1 && two.left < one.right - 1 && one.top < two.bottom - 4 && two.top < one.bottom - 4)).map(([part]) => part);
          return [...cut, ...wide, ...small, ...lines, ...over].map((part) => `${part.tagName}.${part.className} ${part.textContent.slice(0, 24)}`);
        });
        check(bad.length === 0, `${what}: no text is cut, no text lies on another, no button is small ${bad.join(' | ')}`);
      },
      shot: async (picture) => {
        await page.waitForFunction(() => window.oldcity2k.map.complete, null, { timeout: 20000 });
        await wait(350);
        await page.screenshot({ path: path.join(output, `values-${name}-${picture}.png`) });
      },
      /** Tap a tile of the large map. */
      tapTile: async ({ x, y }) => {
        const at = await page.evaluate(({ x, y }) => {
          const { engine, camera } = window.oldcity2k;
          const corners = engine.tileCorners(x, y);
          const middle = [(corners[1][0] + corners[3][0]) / 2, (corners[0][1] + corners[2][1]) / 2];
          camera.stop();
          camera.goTo(...middle);
          return camera.toScreen(...middle);
        }, { x, y });
        await page.touchscreen.tap(...at);
        await wait(500);
      },
    };
    return own;
  };

  for (const [name, size, density, font] of [
    ['393x852', { width: 393, height: 852 }, 3, 'smooth'],
    ['375x667', { width: 375, height: 667 }, 2, 'smooth'],
    ['393x852-dots', { width: 393, height: 852 }, 3, 'pixel'],
    ['375x667-dots', { width: 375, height: 667 }, 2, 'pixel'],
  ]) {
    where = name;
    const own = await openPage(size, density, name, font);
    const { page } = own;
    await own.press('見本の都市で始める');
    await own.pause();
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      engine.allowDisasters(false);
      // storms come only from this check until it asks for the real ones
      const read = engine.status;
      window.advice = 0;
      engine.status = () => ({ ...read.call(engine), advice: window.advice });
    });
    await wait(200);

    // ---- a shortage of power ----
    const power = async () => (await own.news()).filter(({ text }) => text.startsWith('停電'));
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const read = engine.events;
      window.shortages = [];
      engine.events = () => {
        const events = read.call(engine);
        window.shortages.push(...events.filter(({ kind }) => kind === 'powerShortage'));
        return events;
      };
    });
    if ((await power()).length === 0) await own.days(1);
    await wait(300);
    const dark = await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      // the map of the power: 1 is a building without it
      return [...engine.dataMap(5)].flatMap((value, tile) => (value === 1 ? [tile] : []));
    });
    let told = await power();
    check(told.length === 1 && told[0].text === `停電しています。電気の来ていない建物が${number(dark.length)}マスあります` && dark.includes(told[0].x * 128 + told[0].y), `the shortage: ${told.map(({ text, x, y }) => `${text} (${x}, ${y})`)}; the map of the power has ${dark.length} tiles without`);
    // the messages of the start go first
    await page.waitForFunction(() => document.querySelector('#toast').textContent.startsWith('停電'), null, { timeout: 20000 });
    await own.fits('its message');
    if (name === '393x852' || name === '375x667-dots') await own.shot('power');
    await page.locator('#toast button').tap();
    await wait(300);
    const middle = await page.evaluate(() => { const { engine, camera } = window.oldcity2k; const { top, bottom } = { top: document.querySelector('#bar').getBoundingClientRect().bottom, bottom: document.querySelector('#tools').getBoundingClientRect().top }; return engine.tileAt(...camera.toCity(innerWidth / 2, (top + bottom) / 2)); });
    check(middle && Math.abs(middle.x - told[0].x) <= 2 && Math.abs(middle.y - told[0].y) <= 2, `its button shows ${middle?.x},${middle?.y}`);

    // the days until the fifth month: only a far larger shortage is told again
    await own.days(130);
    const shortages = await page.evaluate(() => window.shortages);
    let known = [];
    const expected = shortages.filter(({ day, lacking }) => {
      known = known.filter((one) => day - one.day <= 75);
      const tells = known.length === 0 || lacking >= 2 * Math.max(...known.map((one) => one.lacking)) + 10;
      known.push({ day, lacking });
      return tells;
    });
    told = await power();
    check(shortages.length >= 5 && told.length === expected.length, `${shortages.length} months with a shortage (${shortages.map(({ lacking }) => lacking)}), ${told.length} told`);
    await page.evaluate(() => window.oldcity2k.cities.save());

    // ---- storms ----
    const storms = async () => (await own.news()).filter(({ text }) => text.endsWith('の警報が出ています')).map(({ text }) => text.slice(0, -9));
    for (const advice of [17, 17, 5, 18, 18, 19, 19, 0, 17]) {
      // another month: the same text twice in one month is one message
      if (advice === 0) await own.days(25);
      await page.evaluate((advice) => (window.advice = advice), advice);
      await own.moment();
    }
    check((await storms()).join() === '吹雪,ハリケーン,竜巻,吹雪', `each warning is told once when it begins: ${await storms()}`);
    await page.waitForFunction(() => document.querySelector('#toast').textContent.endsWith('の警報が出ています'), null, { timeout: 30000 });
    await own.fits('a warning');
    if (name === '393x852') await own.shot('storm');

    // ---- the months of the budget ----
    await own.info('budget');
    await own.fits('the budget');
    const slide = (label, value) =>
      page.getByRole('slider', { name: label, exact: true }).evaluate((input, value) => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, String(value));
    await slide('住宅の税', 11);
    await slide('警察', 70);
    const rates = Object.entries((await own.engine('budget')).items).map(([item, { rate }]) => (item === 'homesTax' ? 11 : item === 'police' ? 70 : rate));
    const months = await own.engine('budgetMonths', rates);
    const budget = await own.engine('budget', rates);
    check(budget.months > 0 && budget.months < 12, `${budget.months} months of this year are over`);
    const follows = async (item, short) => {
      let sum = 0;
      const wanted = months[item].map(({ base, rate, amount }, at) => [at >= budget.months, `${at + 1}月`, ...(short ? [] : [number(base), `${rate}%`]), signed(amount), signed((sum += amount))]);
      const shown = await own.table();
      const { yearToDate, estimate } = budget.items[item];
      const totals = [months[item].slice(0, budget.months), months[item]].map((rows) => rows.reduce((all, { amount }) => all + amount, 0));
      return { ok: JSON.stringify(shown) === JSON.stringify(wanted) && (await own.sums()).join() === [signed(yearToDate), signed(estimate)].join() && totals.join() === [yearToDate, estimate].join(), text: `${shown[0]?.slice(1).join(' ')} ... ${shown[11]?.slice(1).join(' ')}; ${await own.sums()}` };
    };
    for (const [item, label] of Object.entries(ITEMS)) {
      const before = await page.locator('#sheet-body').evaluate((body) => body.scrollTop);
      await page.locator(`[data-item="${item}"] .rate-head`).tap();
      await wait(300);
      const { ok, text } = await follows(item, false);
      check(ok && (await own.title()) === `${label}の12か月`, `${await own.title()}: ${text}`);
      await own.fits(`the months of ${item}`);
      if (item === 'homesTax' && (name === '393x852' || name === '375x667-dots')) await own.shot('months');
      await own.press('戻る');
      check((await own.title()) === '予算' && (await page.getByRole('slider', { name: '住宅の税' }).inputValue()) === '11' && (await page.locator('#sheet-body').evaluate((body) => body.scrollTop)) >= before, 'and back to the budget with the tried rate');
    }
    await own.press('元の率に戻す');
    const issued = await page.evaluate(() => [1, 2, 3].map(() => window.oldcity2k.engine.issueBond()));
    check(issued.join() === '0,0,0', `three bonds: ${issued}`);
    for (const [id, item] of [['ordinances', 'ordinances'], ['bonds', 'bonds']]) {
      await own.info(id);
      const all = await own.engine('budgetMonths');
      const back = await own.title();
      await page.locator('.choice.link', { hasText: '12か月の表' }).tap();
      await wait(300);
      const shown = await own.table();
      check(shown.length === 12 && shown.every(([, , amount], at) => amount === signed(all[item][at].amount)), `${await own.title()}: ${shown[0].slice(1).join(' ')} ... ${shown[11].slice(1).join(' ')}`);
      await own.fits(`the months of the ${item}`);
      await own.press('戻る');
      check((await own.title()) === back, `and back to ${back}`);
    }

    // ---- the bonds ----
    await own.info('bonds');
    const bonds = await own.engine('bonds');
    check((await own.sums()).join('|') === [`7段階の${bonds.credit + 1}`, dollars(bonds.cityValue * 1000)].join('|'), `the credit and the value of the city: ${await own.sums()}`);
    const each = await page.evaluate(() => [...document.querySelectorAll('.bond-rates b')].map((part) => part.textContent));
    check(bonds.rates.length === 3 && each.join() === bonds.rates.map((rate) => `${rate}%`).join(), `the rate of each bond: ${each}`);
    await own.fits('the bonds');
    await page.locator('#sheet-body').evaluate((body) => (body.scrollTop = body.scrollHeight));
    if (name === '393x852' || name === '375x667-dots') await own.shot('bonds');

    // ---- the ages ----
    await own.info('population');
    const { cohorts } = await own.engine('population');
    for (const [label, key, unit] of [['平均寿命', 'lifeExpectancy', '年'], ['教育の指数', 'education', ''], ['人数', 'residents', '']]) {
      await page.getByRole('radio', { name: label, exact: true }).tap();
      await wait(300);
      const ages = await page.evaluate(() => [...document.querySelectorAll('.age')].map((row) => [row.querySelector('b').textContent, row.querySelector('i').getBoundingClientRect().width]));
      const [top, widest] = [Math.max(...cohorts.map((cohort) => cohort[key])), Math.max(...ages.map(([, width]) => width))];
      check(ages.length === 20 && ages.every(([text, width], at) => text === (key === 'residents' ? number(cohorts[at][key]) : cohorts[at].residents ? `${cohorts[at][key]}${unit}` : '—') && Math.abs(width / widest - cohorts[at][key] / top) < 0.02), `${label}: ${ages.map(([text]) => text).join(' ')}`);
      await own.fits(label);
      if (name === '393x852' && key === 'education') {
        await page.locator('#sheet .chips').scrollIntoViewIfNeeded();
        await page.locator('#sheet-body').evaluate((body) => (body.scrollTop = 200));
        await own.shot('ages');
      }
    }

    // ---- the neighbors ----
    await own.info('neighbors');
    const { cities } = await own.engine('neighbors');
    const near = await page.evaluate(() => [...document.querySelectorAll('.neighbor')].map((row) => [Number(row.dataset.side), row.querySelector('small').textContent]));
    check(near.length === 4 && near.every(([side, text]) => { const city = cities.find((one) => one.side === side); return text === (city.name ? `価値 ${number(city.value)}` : ''); }), `the values of the neighbors: ${near.map(([, text]) => text)}`);
    await own.fits('the neighbors');
    if (name === '393x852') await own.shot('neighbors');

    // ---- the output of the power plants ----
    await own.press('閉じる');
    const tools = await own.engine('tools');
    check(tools.every(({ tool, output }) => output === (OUTPUTS[tool] ?? 0)), `the outputs: ${tools.filter(({ output }) => output).map(({ tool, output }) => `${tool} ${output}`)}`);
    await own.press('電気水道');
    const cards = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#sheet .tool')].map((card) => [card.dataset.tool, card.querySelector('small').innerText])));
    check(Object.entries(OUTPUTS).every(([tool, output]) => cards[tool]?.startsWith(`${number(output)}MW`)) && Object.entries(cards).every(([tool, text]) => tool in OUTPUTS || !text.includes('MW')), `on the cards: ${Object.values(cards).join(' ').replace(/\s+/g, ' ')}`);
    await own.fits('the cards');
    if (name === '393x852' || name === '375x667-dots') await own.shot('plants');
    await page.locator('[data-tool="38"]').tap();
    await wait(400);
    check((await page.locator('#dock').innerText()).includes('出力 200MW'), `the dock: ${(await page.locator('#dock').innerText()).replace(/\s+/g, ' ')}`);
    await own.fits('the dock');
    await own.press('やめる');

    // ---- the land ----
    const hall = await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      // the sample has none: build one on free land in the middle of the map
      for (let x = 40; x < 90; x++) for (let y = 40; y < 90; y++) {
        const free = [0, 1, 2].every((dx) => [0, 1, 2].every((dy) => engine.query(x + dx - 1, y + dy - 1).building === 0 && engine.query(x + dx - 1, y + dy - 1).zone === 0));
        if (free && engine.build(61, { x, y }, { x, y }).state === 1 && engine.query(x, y).building === 208) return { x, y };
      }
      return null;
    });
    await own.tapTile(hall);
    check((await own.title()).includes('市役所'), `a tap on ${hall.x},${hall.y}: ${await own.title()}`);
    await own.fits('the city hall');
    await own.press('土地利用の割合');
    const land = await own.engine('landUse');
    const shown = await own.table();
    check((await own.title()) === '土地利用の割合' && JSON.stringify(shown.map(([, ...cells]) => cells)) === JSON.stringify(land.map(({ tiles, percent }, at) => [USES[at], number(tiles), `${percent}%`])), `the land: ${shown.map(([, ...cells]) => cells.join(' ')).join(', ')}`);
    await own.fits('the land');
    if (name === '393x852') await own.shot('land');
    await own.press('戻る');
    check((await own.title()).includes('市役所'), `and back to ${await own.title()}`);
    await own.press('閉じる');

    // ---- the messages after a reload, and a real storm ----
    await page.evaluate(() => {
      window.advice = 17;
      return window.oldcity2k.cities.save();
    });
    const before = (await own.news()).length;
    await page.reload();
    await own.ready();
    await wait(500);
    await own.pause();
    check((await own.news()).length === before, `after a reload the ${before} messages stay, and none comes again`);
    const [passed, advice] = await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      engine.setSpeed(5);
      const begin = engine.status().ageInDays;
      for (let turn = 0; turn < 2000000 && !(engine.status().advice >= 17) && engine.status().ageInDays < begin + 300 * 60; turn++) {
        engine.advance(50, performance.now() + turn * 50);
        if (engine.status().question) engine.answer(false);
      }
      engine.setSpeed(1);
      return [Math.floor((engine.status().ageInDays - begin) / 25), engine.status().advice];
    });
    await own.moment();
    if (await page.locator('#sheet.fixed').count()) check(false, `a question waits: ${await own.title()}`);
    const last = (await storms()).pop();
    check(advice >= 17 && last === { 17: '吹雪', 18: 'ハリケーン', 19: '竜巻' }[advice], `a warning of the engine after ${passed} months: ${advice}, ${last}`);
    await own.context.close();
  }

  // ---- the module against the native program ----
  where = 'module';
  {
    const own = await openPage({ width: 393, height: 852 }, 1, 'module', 'smooth');
    const lines = await own.page.evaluate(async () => {
      const file = await (await fetch('generated-128.SC2')).arrayBuffer();
      const { engine } = window.oldcity2k;
      // no frame of the page may come between
      engine.openCity(file, 1);
      engine.setSpeed(4);
      const lines = [];
      const print = (name, values) => lines.push([name, ...values].join(' '));
      const land = () => print('land', engine.landUse().flatMap(({ tiles, percent }) => [tiles, percent]));
      let now = 0;
      const days = (count) => {
        const last = engine.status().ageInDays + count;
        while (engine.status().ageInDays < last) {
          now += 200;
          engine.advance(200, now);
          while (engine.status().question) engine.answer(false);
          for (const { kind, ...values } of engine.events()) if (kind === 'powerShortage') print('PowerShortage', Object.values(values));
        }
      };
      print('outputs', engine.tools().flatMap(({ tool, output }) => [tool, output]));
      land();
      days(30);
      for (let x = 0; x < 128; x++) for (let y = 0; y < 128; y++) {
        const { building } = engine.query(x, y);
        if (building >= 0xc6 && building <= 0xcf) engine.build(0, { x, y }, { x, y });
      }
      land();
      days(30);
      land();
      engine.setSpeed(1);
      return lines;
    });
    const wanted = fs.readFileSync(native, 'utf8').trim().split('\n').filter((line) => /^(outputs|land|PowerShortage) /.test(line));
    check(lines.length === 7 && lines.join('\n') === wanted.join('\n'), `${lines.length} lines as the native ones: ${lines.filter((line) => line.startsWith('Power')).join(', ')}`);
    await own.context.close();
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
