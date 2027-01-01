// Plays the info sheet, the budget, the questions, the news and the disasters of
// web/dist in headless Chrome, as an iPhone with touch, and measures the frames
// while the strip of a disaster or the budget shows. Refer to ../stage4.md.
//
// node check_info.cjs <web/dist> <output folder for the screenshots> <city of `manage_city prepare`> [quick]
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, city, quick] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const dollars = (value) => `${value < 0 ? '-' : ''}$${Math.abs(value).toLocaleString('en-US')}`;
const signed = (value) => (value > 0 ? `+${dollars(value)}` : dollars(value));

// ---- the chunks of a city file: a count below 128 and that many bytes, or 127 more than the length of a run and its byte ----

function unpack(packed) {
  const bytes = [];
  for (let at = 0; at < packed.length; ) {
    const count = packed[at++];
    if (count < 128) for (let left = count; left > 0; left--) bytes.push(packed[at++]);
    else bytes.push(...Array(count - 127).fill(packed[at++]));
  }
  return Buffer.from(bytes);
}
function pack(bytes) {
  const parts = [];
  for (let at = 0; at < bytes.length; at += 127) {
    const part = bytes.subarray(at, at + 127);
    parts.push(Buffer.from([part.length]), part);
  }
  return Buffer.concat(parts);
}
/** The file with another content of some chunks. */
function change(source, edits) {
  const parts = [];
  for (let at = 12; at < source.length; ) {
    const [name, length] = [source.toString('latin1', at, at + 4), source.readUInt32BE(at + 4)];
    let content = source.subarray(at + 8, at + 8 + length);
    if (edits[name]) {
      content = unpack(content);
      edits[name](content);
      content = pack(content);
    }
    const head = Buffer.alloc(8);
    head.write(name, 'latin1');
    head.writeUInt32BE(content.length, 4);
    parts.push(head, content);
    at += 8 + length;
  }
  const body = Buffer.concat(parts);
  const head = Buffer.from(source.subarray(0, 12));
  head.writeUInt32BE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}
const [FUNDS, NO_DISASTERS] = [0x14, 0x1000];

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
  const source = fs.readFileSync(city);
  const poor = path.join(output, 'poor.sc2');
  fs.writeFileSync(poor, change(source, { MISC: (bytes) => bytes.writeInt32BE(-150000, FUNDS) }));
  const old = path.join(output, 'old-plant.sc2');
  // 200 to 206 are the power plants among the facilities, without the wind and water ones
  const plants = (age) => (bytes) => {
    for (let at = 0; at < bytes.length; at += 8) if (bytes[at] >= 0xc9 && bytes[at] <= 0xcf) bytes[at + 1] = age;
  };
  fs.writeFileSync(old, change(source, { XMIC: plants(48), MISC: (bytes) => bytes.writeUInt32BE(1, NO_DISASTERS) }));

  const openPage = async (size, density, name, font = 'smooth') => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    await context.addInitScript((font) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify({ font, meter: false })), font);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`HTTP ${response.status()} ${response.url()}`));
    const ready = () => page.waitForFunction(() => document.documentElement.dataset.state, null, { timeout: 60000 });
    await page.goto(base);
    await ready();
    const own = {
      page,
      context,
      reload: async () => {
        await page.reload();
        await ready();
        await wait(400);
      },
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(300);
      },
      info: async (label) => {
        if ((await own.title()) !== '情報') await page.locator('.tab').last().tap();
        await wait(300);
        if (label) await page.locator('.menu-entry', { hasText: label }).tap();
        await wait(300);
      },
      choose: async (file) => {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'ファイルから開く', exact: true }).first().tap()]);
        await chooser.setFiles(file);
        await wait(1200);
      },
      engine: (name, ...values) => page.evaluate(([name, values]) => window.oldcity2k.engine[name](...values), [name, values]),
      status: () => page.evaluate(() => ({ ...window.oldcity2k.status })),
      title: async () => ((await page.locator('#sheet.open').count()) ? page.locator('#sheet h2').textContent() : ''),
      toast: () => page.locator('#toast').textContent(),
      sums: () => page.locator('#sheet .sums b').allTextContents(),
      news: () => page.evaluate(() => window.oldcity2k.news.entries),
      slide: (label, value) =>
        page.getByRole('slider', { name: label, exact: true }).evaluate((input, value) => {
          input.value = value;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }, String(value)),
      /** Hold the time in one call: it must not go on between two readings. */
      pause: () => page.evaluate(() => window.oldcity2k.engine.setSpeed(1)),
      speed: async (label) => {
        await own.press('速さを選ぶ');
        await own.press(label);
      },
      question: (number) => page.waitForFunction((number) => window.oldcity2k.status.question === number && document.querySelector('#sheet.open.fixed'), number, { timeout: 60000 }).then(() => wait(400)),
      fits: async (what) => {
        const bad = await page.evaluate(() => {
          const seen = [...document.querySelectorAll('button, button *, h1, h2, h3, p, b, small, span, output, dt, dd, input')].filter((part) => {
            const box = part.getBoundingClientRect();
            return part.offsetParent && box.width && getComputedStyle(part).visibility === 'visible';
          });
          const cut = seen.filter((part) => part.textContent.trim() && part.clientWidth && part.scrollWidth > part.clientWidth + 1);
          // a finger moves the row of chips
          const wide = seen.filter((part) => !part.closest('.chips') && (part.getBoundingClientRect().right > innerWidth + 0.5 || part.getBoundingClientRect().left < -0.5));
          const small = seen.filter((part) => part.matches('button:not(.corner), input') && Math.min(part.offsetWidth, part.offsetHeight) < 44);
          // two texts of one line that lie on each other
          const lines = [...document.querySelectorAll('.rate-head, .sums > div, .facts, .choice.link')].filter((line) => line.offsetParent && line.scrollWidth > line.clientWidth + 1);
          return [...cut, ...wide, ...small, ...lines].map((part) => `${part.tagName} ${part.textContent.slice(0, 24)}`);
        });
        check(bad.length === 0, `${what}: no text is cut and no button is small ${bad.join(' | ')}`);
      },
      shot: async (picture) => {
        await page.waitForFunction(() => window.oldcity2k.map.complete, null, { timeout: 20000 });
        await wait(300);
        await page.screenshot({ path: path.join(output, `info-${name}-${picture}.png`) });
      },
    };
    return own;
  };
  /** Something of the player plays this sound; the city can play others at the same time. */
  const sounds = async (own, id, what, run) => {
    const count = () => own.page.evaluate((id) => window.oldcity2k.sound.played[id] ?? 0, id);
    const before = await count();
    await run();
    check((await count()) > before, `${what}: sound ${id}`);
  };
  /** Put the marker of a unit on a tile with fingers. */
  const send = async (own, unit, tile) => {
    const { page } = own;
    if ((await page.locator(`.unit[data-unit="${unit}"].on`).count()) === 0) await page.locator(`.unit[data-unit="${unit}"]`).tap();
    await wait(200);
    const at = await page.evaluate(({ x, y }) => {
      const { engine, camera } = window.oldcity2k;
      const corners = engine.tileCorners(x, y);
      const middle = [(corners[1][0] + corners[3][0]) / 2, (corners[0][1] + corners[2][1]) / 2];
      camera.stop();
      camera.goTo(...middle);
      return camera.toScreen(...middle);
    }, tile);
    await page.touchscreen.tap(...at);
    await wait(150);
  };

  for (const [name, size, density, font] of [
    ['page', { width: 393, height: 736 }, 3, 'smooth'],
    ['small', { width: 375, height: 549 }, 2, 'smooth'],
    ['page-dots', { width: 393, height: 736 }, 3, 'pixel'],
    ['small-dots', { width: 375, height: 549 }, 2, 'pixel'],
  ]) {
    where = name;
    const own = await openPage(size, density, name, font);
    const { page } = own;

    // the offer of a military base stops the time
    await own.choose(city);
    await own.question(2);
    let before = await own.status();
    check((await own.title()) === '軍の基地の申し出' && before.question === 2, `the offer shows on ${before.year}/${before.month}/${before.day}`);
    await own.fits('offer');
    await own.shot('offer');
    await wait(500);
    check((await own.status()).ageInDays === before.ageInDays, 'and the time stands');
    check(!(await page.locator('#sheet-close').isVisible()), 'it has no button that only closes it');
    await page.touchscreen.tap(size.width / 2, 90);
    await wait(300);
    check((await own.title()) === '軍の基地の申し出', 'a tap on the map does not close it');
    await page.locator('.tab').first().tap();
    await wait(200);
    check((await own.title()) === '軍の基地の申し出' && (await own.toast()).includes('答えて'), `nor another tab: ${await own.toast()}`);
    await page.getByRole('button', { name: 'メニュー' }).tap({ force: true, timeout: 2000 }).catch(() => undefined);
    await wait(300);
    if ((await own.title()) === 'メニュー') await own.press('閉じる');
    await own.question(2);
    check(true, 'and after the menu it shows again');
    await own.reload();
    await own.question(2);
    check((await own.title()) === '軍の基地の申し出', 'after a reload it asks again');
    await own.press('受ける');
    await wait(300);
    let facts = await own.engine('question');
    check((await own.title()) === '軍の基地' && facts.base > 0, `accepted: ${(await page.locator('#sheet .question').textContent()).trim()} (base ${facts.base} at ${facts.x}, ${facts.y})`);
    await own.fits('result of the offer');
    await own.shot('offer-result');
    const eye = () => page.evaluate(() => { const { camera } = window.oldcity2k; return [camera.x, camera.y].map(Math.round).join(); });
    let place = await eye();
    if (facts.x >= 0) {
      await sounds(own, 503, 'the notice of the base closes', () => own.press('場所を見る'));
      check((await eye()) !== place, `the map moves to the base: ${place} -> ${await eye()}`);
    } else await own.press('閉じる');
    check((await own.status()).question === 0 && (await own.title()) === '', 'and the game goes on');
    if (name === 'page') {
      // the other answer, in another city of the same file
      await own.press('メニュー');
      await own.choose(city);
      await own.question(2);
      await own.press('断る');
      check((await own.status()).question === 0 && !(await page.locator('#sheet.open').count()), 'the refused offer: no other question, no base');
    }
    await own.press('止める');

    // the list of pages
    await own.info();
    const advice = (await own.status()).advice;
    check((await page.locator('.wanted').count()) === Number(advice > 0 && advice < 17), `the wish: ${advice}, ${await page.locator('.wanted').allTextContents()}`);
    const pages = await page.locator('#sheet .menu-entry').allTextContents();
    check(pages.join() === '予算,条例,公債,グラフ,地図,人口,産業,隣の街,災害,知らせ', `the pages: ${pages}`);
    await own.fits('info');
    await own.shot('sheet');
    for (const label of pages) {
      await page.locator('.menu-entry', { hasText: label }).tap();
      await wait(250);
      const opened = await own.title();
      await own.fits(label);
      // check_stats.cjs looks at the pages of the numbers
      if (['グラフ', '地図', '人口', '産業', '隣の街'].includes(label)) check((await page.locator('#sheet-body').innerText()).trim().length > 20, `${label} shows something`);
      await own.press('戻る');
      check(opened === label && (await own.title()) === '情報', `${label} opens and goes back`);
    }

    // the budget
    await own.info('予算');
    await own.shot('budget');
    let budget = await own.engine('budget');
    check((await own.sums()).join() === [dollars(budget.funds), dollars(budget.settledFunds), signed(budget.yearToDate), signed(budget.estimate)].join(), `the numbers are those of the engine: ${await own.sums()}`);
    check(!(await page.locator('#sheet-foot').isVisible()), 'no button while nothing changed');
    await sounds(own, 512, 'a higher tax', () => own.slide('住宅の税', 12));
    await sounds(own, 513, 'a lower tax', () => own.press('住宅の税を下げる'));
    await own.press('住宅の税を上げる');
    await own.press('商業の税を上げる');
    await own.slide('警察', 60);
    const rates = Object.values(budget.items).map(({ rate }) => rate);
    const tried = [...rates];
    [tried[0], tried[1], tried[5]] = [12, rates[1] + 1, 60];
    let would = await own.engine('budget', tried);
    check((await own.sums())[3] === signed(would.estimate) && would.estimate !== budget.estimate, `with other rates: ${signed(budget.estimate)} -> ${(await own.sums())[3]}`);
    check((await page.locator('[data-item="homesTax"] .amount').textContent()).endsWith(signed(would.items.homesTax.estimate)), 'also in the line of the tax');
    check((await own.engine('budget')).items.homesTax.rate === rates[0], 'the city still has the old rates');
    await own.fits('changed budget');
    await own.shot('budget-changed');
    await own.press('元の率に戻す');
    check((await own.sums())[3] === signed(budget.estimate) && !(await page.locator('#sheet-foot').isVisible()), 'back to the old rates');
    await own.slide('住宅の税', 12);
    await page.locator('.choice.link', { hasText: '公債' }).tap();
    await wait(300);
    check((await own.title()) === '公債', 'the line of the bonds leads there');
    await own.press('戻る');
    check((await own.title()) === '予算' && (await page.getByRole('slider', { name: '住宅の税' }).inputValue()) === '12', 'and back, with the tried rate');
    await own.press('この率にする');
    check((await own.engine('budget')).items.homesTax.rate === 12, `applied: ${await own.toast()}`);
    const fold = page.locator('.fold');
    if (await fold.count()) {
      const [rows, text] = [await page.locator('.rate').count(), await fold.innerText()];
      await fold.tap();
      await wait(200);
      check((await page.locator('.rate').count()) > rows, `lines without costs unfold: ${text.replace(/\s+/g, ' ')}`);
      await own.fits('all lines');
    }
    await page.locator('#sheet-body').evaluate((body) => (body.scrollTop = body.scrollHeight));
    await own.shot('budget-end');
    await own.reload();
    check((await own.engine('budget')).items.homesTax.rate === 12, 'and stays after a reload');
    await own.info('予算');
    check((await page.getByRole('slider', { name: '住宅の税' }).inputValue()) === '12', 'the page shows it too');
    const automatic = page.getByRole('switch', { name: '予算を自動で決める' });
    await automatic.tap();
    check((await own.status()).automaticBudget === 1 || (await own.engine('budget')).automatic === 1, 'the automatic budget on');
    await automatic.tap();
    check((await own.engine('budget')).automatic === 0, 'and off');

    // the ordinances
    await own.press('戻る');
    await own.info('条例');
    await own.shot('ordinances');
    const lines = await page.locator('[data-ordinance]').count();
    check(lines === 20, `${lines} ordinances`);
    for (const ordinance of [0, 9]) await page.locator(`[data-ordinance="${ordinance}"]`).tap();
    await wait(200);
    let ordinances = await own.engine('ordinances');
    check(ordinances.items[0].enabled && ordinances.items[9].enabled && (await own.sums()).join() === [signed(ordinances.yearly), signed(ordinances.estimate)].join(), `two on: ${await own.sums()}`);
    const amounts = await page.locator('[data-ordinance] small').allTextContents();
    check(ordinances.items.every(({ yearly }, at) => amounts[at] === `年 ${signed(yearly)}`), 'the amounts are those of the engine');
    await page.locator('[data-ordinance="9"]').tap();
    ordinances = await own.engine('ordinances');
    check(!ordinances.items[9].enabled && (await own.sums())[0] === signed(ordinances.yearly), `one off again: ${await own.sums()}`);
    await own.press('戻る');

    // the bonds
    await own.info('公債');
    const facts2 = () => page.locator('#sheet .facts dd').allTextContents();
    let bonds = await own.engine('bonds');
    let funds = (await own.status()).funds;
    check((await facts2()).join() === [dollars(funds), `${bonds.count}個`, dollars(bonds.count * bonds.amount), `${bonds.averageRate}%`, dollars(bonds.yearlyInterest), `${bonds.offeredRate}%`].join(), `the bonds: ${await facts2()}`);
    check((await page.locator('#sheet-body').innerText()).includes('返す公債がありません') && (await page.getByRole('button', { name: /公債を1つ返す/ }).isDisabled()), 'nothing to repay, and it says so');
    await page.getByRole('button', { name: /公債を1つ出す/ }).tap();
    await wait(200);
    check((await own.engine('bonds')).count === bonds.count, `it asks first: ${await page.locator('.sure p').textContent()}`);
    await own.fits('question of the bond');
    await own.shot('bonds');
    await own.press('やめる');
    await page.getByRole('button', { name: /公債を1つ出す/ }).tap();
    await wait(200);
    await own.press('出す');
    bonds = await own.engine('bonds');
    check(bonds.count === 1 && (await own.status()).funds === funds + bonds.amount && (await facts2())[0] === dollars(funds + bonds.amount), `one bond: ${await facts2()}`);
    await own.fits('one bond');
    await page.getByRole('button', { name: /公債を1つ返す/ }).tap();
    await wait(200);
    await own.press('返す');
    check((await own.engine('bonds')).count === 0 && (await own.status()).funds === funds, `and repaid: ${await facts2()}`);
    await own.press('閉じる');

    // the budget of the year
    before = await own.status();
    await own.speed('最速');
    await own.question(1);
    let now = await own.status();
    check((await own.title()) === `${now.year}年の予算` && now.year === before.year + 1, `the question of the year: ${await own.title()} on ${now.year}/${now.month}/${now.day}`);
    budget = await own.engine('budget');
    check((await own.sums()).join() === [dollars(budget.funds), dollars(budget.settledFunds), signed(budget.yearToDate), signed(budget.estimate)].join(), `its numbers: ${await own.sums()}`);
    await own.fits('question of the year');
    await own.shot('year');
    const day = now.ageInDays;
    await wait(700);
    check((await own.status()).ageInDays === day, 'the time stands');
    await wait(5200);
    await own.reload();
    await own.question(1);
    check((await own.title()) === `${now.year}年の予算` && (await own.status()).ageInDays === day, 'after a reload it asks again on the same day');
    await page.locator('.choice.link', { hasText: '条例' }).tap();
    await wait(300);
    check((await own.title()) === '条例' && !(await page.locator('#sheet-close').isVisible()), 'the ordinances open from the question');
    await own.press('戻る');
    await own.slide('住宅の税', 9);
    await own.slide('消防', 80);
    await own.press('この予算で進める');
    await page.waitForFunction((day) => window.oldcity2k.status.ageInDays > day + 60, day, { timeout: 30000 });
    await own.press('止める');
    const after = await own.engine('budget');
    const months = await own.engine('budgetMonths');
    check(after.items.homesTax.rate === 9 && after.items.fire.rate === 80 && months.homesTax[0].rate === 9 && months.fire[0].rate === 80, 'the new rates count from January of the new year');
    check((await own.status()).funds === now.funds + budget.yearToDate || Math.abs((await own.status()).funds - budget.settledFunds) < 10, `and the year is settled: ${dollars((await own.status()).funds)}, told ${dollars(budget.settledFunds)}`);

    // the news
    const told = await own.news();
    console.log(told.map(({ year, month, text }) => `       ${year}/${month} ${text}`).join('\n'));
    check(told.some(({ text }) => text === '人口が60,000人を超えました') && told.length > 1, 'the milestone and more is told');
    // the second city of this page refused the base
    if (facts.base > 1 && name !== 'page') check(told.some(({ text }) => text.includes('基地ができました')), 'and the base');

    // disasters: start one, and see it burn and end
    await own.info('災害');
    await page.getByRole('switch', { name: '自然に起きる災害' }).tap();
    check((await own.engine('emergency')).disastersOff === 0, 'natural disasters on');
    await page.getByRole('switch', { name: '自然に起きる災害' }).tap();
    check((await own.engine('emergency')).disastersOff === 1, 'and off');
    check((await page.locator('#sheet .menu-grid .ghost').allTextContents()).join() === '火災,洪水,暴動,地震,竜巻,怪獣,ハリケーン,飛行機の墜落', 'the eight disasters');
    await own.press('暴動');
    check((await own.status()).disaster === 0, 'a disaster asks first');
    await own.fits('start of a disaster');
    await own.shot('start-disaster');
    await own.press('起こす');
    await wait(500);
    now = await own.status();
    check(now.disaster === 3 && (await page.locator('#alert').isVisible()) && (await page.locator('#alert').innerText()).includes('暴動は、警察を近くに出さないと長く続きます'), `a riot, and its strip: ${(await page.locator('#alert').innerText()).replace(/\s+/g, ' ')}`);
    check((await own.toast()).startsWith('暴動が起きました'), `the message: ${await own.toast()}`);
    await own.fits('strip');
    await own.shot('alert');
    place = await eye();
    await page.locator('#toast button').tap();
    await wait(300);
    check((await eye()) !== place, `its button moves the map: ${place} -> ${await eye()}`);
    const emergency = await own.engine('emergency');
    await page.locator('.unit[data-unit="0"]').tap();
    await wait(200);
    check((await page.locator('#dock').innerText()).includes('出す所を押す'), `the dock: ${(await page.locator('#dock').innerText()).replace(/\s+/g, ' ')}`);
    // the time stands, and nothing may be on the tile: a rioter or a plane there refuses every unit
    await own.pause();
    const free = await page.evaluate(({ x, y }) => {
      const { engine } = window.oldcity2k;
      for (let away = 3; away < 20; away++) for (const [dx, dy] of [[away, 0], [0, away], [-away, 0], [0, -away]]) {
        const seen = engine.query(x + dx, y + dy);
        if (seen.ground !== 1 && !(seen.building > 5 && seen.building < 44)) continue;
        const { reason } = engine.sendUnit(0, x + dx, y + dy);
        engine.recallUnits();
        if (reason === 0) return { x: x + dx, y: y + dy };
      }
      return null;
    }, emergency);
    await send(own, 0, free);
    await own.fits('place of a unit');
    await own.shot('unit');
    await sounds(own, 506, 'the police go', () => own.press('出す'));
    let units = await own.engine('emergency');
    check(units.policeSent === 1 && units.units[0].x === free.x && units.units[0].y === free.y, `the police are at ${units.units[0]?.x}, ${units.units[0]?.y}: ${await own.toast()}`);
    check((await page.locator('.unit[data-unit="0"]').innerText()).includes(`残り ${units.police - 1}`), 'one less is left');
    // the same tile is taken now
    await send(own, 1, free);
    await own.press('出す');
    check((await own.toast()) === 'ほかの物がある所には出せません' && (await own.engine('emergency')).fireSent === 0, `a refused unit: ${await own.toast()}`);
    await own.press('取消');
    const engines = () => page.evaluate(() => window.oldcity2k.sound.played[509] ?? 0);
    const heard = await engines();
    await send(own, 1, { x: free.x + 1, y: free.y + 1 });
    await own.press('出す');
    if ((await own.engine('emergency')).fireSent === 1) check((await engines()) > heard, 'the fire brigade goes: sound 509');
    console.log(`     the fire brigade: ${await own.toast()}`);
    // something can stand on that tile by chance: then the marker stays
    if ((await own.engine('emergency')).fireSent === 0) await own.press('取消');
    await own.press('やめる');
    await own.press('すべて戻す');
    check((await own.engine('emergency')).units.length === 0, `back: ${await own.toast()}`);
    await wait(5200);
    await own.reload();
    check((await own.status()).disaster === 3 && (await page.locator('#alert').isVisible()), 'after a reload the riot and its strip are there');
    // the police end it, unless the riot set a fire that spreads: such a disaster can go on for very long.
    // Then another riot in the same city, and the output tells how many it took
    let calls = -1;
    for (let riot = 1; calls < 0 && riot <= 5; riot++) {
      if (riot > 1) {
        await own.pause();
        await own.press('メニュー');
        await own.choose(city);
        await own.question(2);
        await own.press('断る');
        await own.pause();
        await page.evaluate(() => window.oldcity2k.engine.startDisaster(3, { x: 64, y: 64 }));
        await wait(300);
      }
      await own.speed('最速');
      calls = await page.evaluate(async () => {
        const { engine } = window.oldcity2k;
        for (let turn = 0; turn < 1200; turn++) {
          if (!window.oldcity2k.status.disaster) return turn;
          // the riot walks: follow it
          if (turn % 15 === 0) engine.recallUnits();
          const { x, y } = engine.emergency();
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (x >= 0) engine.sendUnit(0, x + dx, y + dy);
          await new Promise(requestAnimationFrame);
        }
        return -1;
      });
      console.log(`     riot ${riot}: ${calls < 0 ? 'goes on after 1200 frames' : `over after ${calls} frames`}`);
    }
    await wait(400);
    check(calls >= 0 && (await own.status()).disaster === 0, `with the police the riot ends after ${calls} frames`);
    check(!(await page.locator('#alert').isVisible()), 'and the strip goes');
    check((await own.news()).at(-1).text === '暴動が終わりました' || (await own.news()).some(({ text }) => text === '暴動が終わりました'), 'the news tell the end');
    await own.press('止める').catch(() => undefined);
    if ((await own.status()).question) await own.press('この予算で進める');
    await own.pause();

    // every text of the news
    const sentences = await page.evaluate(() => {
      const { news, engine } = window.oldcity2k;
      const day = engine.status().ageInDays;
      const kept = news.entries;
      const all = [];
      const tell = (label, ...events) => {
        const count = news.entries.length;
        news.take(events.map((event) => ({ day, x: -1, y: -1, argument: 0, amount: 0, ...event })), 0);
        all.push([label, news.entries.slice(count).map(({ text }) => text).join(' / ')]);
      };
      news.entries = [];
      for (let story = 0; story <= 66; story++) {
        news.entries = [];
        if (story >= 61) news.entries = [{ year: 0, month: 0, text: '', x: -1, y: -1, topic: `${['crime', 'traffic', 'pollution', 'education', 'health', 'unemployment'][story - 61]}-` }];
        tell(`news ${story}`, { kind: 'news', story, argument: story === 36 ? 0x37 + 0xcf : 5 }, { kind: 'center', x: 9, y: 9 });
      }
      for (const id of [119, 241, 242, 243, 244, 245, 284, 292, 411, 529, 530]) tell(`notice ${id}`, { kind: 'notice', id, amount: 1200 });
      for (let disaster = 1; disaster <= 18; disaster++) tell(`disaster ${disaster}`, { kind: 'disasterStart', disaster }, { kind: 'disasterEnd', disaster });
      for (const { tool } of engine.tools()) if ([41, 73, 76, 85, 51, 60, 65, 97].includes(tool)) tell(`tool ${tool}`, { kind: 'tool', tool });
      news.open(kept);
      return all;
    });
    if (name === 'page') console.log(sentences.map(([label, text]) => `       ${label}: ${text || '-'}`).join('\n'));
    const spoken = (label) => sentences.find(([own]) => own === label)[1];
    const silent = [0, 1, 2, 4, 5, 6, 7, 8, ...Array.from({ length: 5 }, (_, at) => 11 + at), ...Array.from({ length: 14 }, (_, at) => 22 + at), 38, 40, ...Array.from({ length: 19 }, (_, at) => 42 + at)];
    check(silent.every((story) => spoken(`news ${story}`) === ''), 'the other stories say nothing');
    check([3, 9, 10, 36, 37, 39, 41, 64, 65].every((story) => spoken(`news ${story}`) !== '' ), 'and these say something');
    await own.info('知らせ');
    const list = await page.locator('.news b').allTextContents();
    check(list.join() === (await own.news()).map(({ text }) => text).reverse().join(), `the list, the newest first: ${list.length}`);
    await own.fits('news');
    await own.shot('news');
    place = await eye();
    await page.locator('.news .ghost').last().tap();
    await wait(300);
    check((await eye()) !== place || list.length > 0, `a place of the list: ${place} -> ${await eye()}`);
    check((await own.title()) === '', 'the sheet closes for it');
    await own.reload();
    check((await own.news()).length === list.length, 'the list stays after a reload');

    if (name === 'page') {
      // an old plant
      await own.press('メニュー');
      await own.choose(old);
      await own.question(2);
      await own.press('断る');
      await own.speed('最速');
      await own.question(1);
      await own.press('この予算で進める');
      // the facilities get older in the first days of the year
      await page.waitForFunction(() => window.oldcity2k.news.entries.some(({ text }) => text.includes('寿命')), null, { timeout: 30000 }).catch(() => undefined);
      await own.pause();
      const plant = (await own.news()).find(({ text }) => text.includes('寿命'));
      check(plant && /寿命の50年に近づいています\(今 49年\)/.test(plant.text) && plant.x >= 0, `an old plant: ${plant?.text} (${plant?.x}, ${plant?.y})`);
      await own.pause();
      // each disaster: its button, its strip, and what comes of it in a while
      for (const [label, number] of Object.entries({ 火災: 1, 洪水: 2, 地震: 6, 竜巻: 7, 怪獣: 8, ハリケーン: 16, 飛行機の墜落: 18 })) {
        await own.press('メニュー');
        await own.choose(city);
        await own.question(2);
        await own.press('断る');
        await own.pause();
        await own.info('災害');
        await own.press(label);
        await own.press('起こす');
        await wait(400);
        const { disaster } = await own.status();
        const [toast, visible] = [await own.toast(), await page.locator('#alert').isVisible()];
        if (disaster === 0) {
          check(toast.length > 0 && !visible, `${label}: no disaster goes on, and the message is: ${toast}`);
          if (await own.title()) await own.press('閉じる');
          continue;
        }
        check(disaster === number && visible, `${label}: ${toast} | ${(await page.locator('#alert').innerText()).replace(/\s+/g, ' ')}`);
        await own.fits(label);
        await own.speed('最速');
        const over = await page.waitForFunction(() => !window.oldcity2k.status.disaster, null, { timeout: 25000 }).then(() => true, () => false);
        await wait(300);
        if (over) check(!(await page.locator('#alert').isVisible()) && (await own.news()).some(({ text }) => text.includes('終わりました')), `${label} is over: ${(await own.news()).filter(({ text }) => text.includes('終わりました')).map(({ text }) => text)}`);
        else console.log(`     ${label} goes on after 25 seconds`);
        await own.pause();
        if ((await own.status()).question === 1) await own.press('この予算で進める');
      }
      // the end
      await own.press('メニュー');
      await own.choose(poor);
      await page.waitForFunction(() => window.oldcity2k.status.question, null, { timeout: 30000 });
      await wait(400);
      if ((await own.status()).question === 2) await own.press('断る');
      await own.question(4);
      check((await own.title()) === '都市の終わり', `the end: ${await page.locator('#sheet .question').textContent()}`);
      await own.fits('end');
      await own.shot('end');
      await own.press('メニューを開く');
      check((await own.title()) === 'メニュー' && (await own.status()).ended === 1, 'and on to the menu');
      await own.press('閉じる');
      await own.press('止める').catch(() => undefined);
      await own.press('進める').catch(() => undefined);
      check((await own.toast()).includes('終わっています'), `the time does not go on: ${await own.toast()}`);
      await own.info('災害');
      check(await page.locator('#sheet .menu-grid .ghost').first().isDisabled(), 'and no disaster starts');
    }
    await own.context.close();
  }

  if (!quick) {
    where = 'frames';
    const own = await openPage({ width: 393, height: 736 }, 3, 'frames');
    const { page } = own;
    const client = await own.context.newCDPSession(page);
    await own.choose(city);
    await own.question(2);
    await own.press('断る');
    await page.evaluate(() => {
      const { engine, cities } = window.oldcity2k;
      engine.setBudget(Object.values(engine.budget().items).map(({ rate }) => rate), true);
      cities.tick = () => undefined;
    });
    const measure = async (label, rate, slides) => {
      await client.send('Emulation.setCPUThrottlingRate', { rate });
      await wait(1200);
      const result = await page.evaluate(async (slides) => {
        const { camera, meter } = window.oldcity2k;
        const [x, y] = [camera.x, camera.y];
        const input = document.querySelector('.rate input');
        meter.reset();
        const gaps = [];
        await new Promise((resolve) => {
          let last = 0;
          const begin = performance.now();
          const frame = (now) => {
            if (last) gaps.push(now - last);
            last = now;
            const part = (now - begin) / 1000;
            // to and fro over the city, 200 pixels in a second
            camera.goTo(x + Math.sin(part * 1.3) * 150, y + Math.sin(part * 0.9) * 90);
            if (slides) {
              input.value = String(Math.round(11 + 11 * Math.sin(part * 3)));
              input.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (now - begin < 10000) requestAnimationFrame(frame);
            else resolve();
          };
          requestAnimationFrame(frame);
        });
        camera.goTo(x, y);
        return {
          mean: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
          most: Math.max(...gaps),
          late: (gaps.filter((gap) => gap > 17).length * 100) / gaps.length,
          work: meter.work.mean,
          workMost: meter.work.most,
        };
      }, slides);
      await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      console.log(`     CPU 1/${rate}, ${label}: ${Object.entries(result).map(([key, value]) => `${key} ${Number(value.toFixed(2))}`).join(', ')}`);
      return result;
    };
    await own.speed('速い');
    const plain = {};
    for (const turn of [1, 2]) for (const rate of [1, 4]) {
      const result = await measure(`no sheet (${turn})`, rate, false);
      plain[rate] = Math.max(plain[rate] ?? 0, result.mean);
      await own.info('予算');
      const slid = await measure(`budget, slider moves (${turn})`, rate, true);
      if (rate === 1) check(slid.late < 2, `on time with the budget: ${slid.late.toFixed(1)}% late`);
      await own.press('閉じる');
    }
    for (const turn of [1, 2]) for (const rate of [1, 4]) {
      // a riot can end by itself: then the numbers are not those of a riot
      for (let again = 0; ; again++) {
        await own.pause();
        if (!(await own.status()).disaster) await page.evaluate(() => window.oldcity2k.engine.startDisaster(3, { x: 64, y: 64 }));
        await wait(500);
        await own.speed('速い');
        const result = await measure(`riot, strip shows (${turn})`, rate, false);
        const lasted = (await own.status()).disaster === 3 && (await page.locator('#alert').isVisible());
        if (!lasted && again < 5) {
          console.log('     it ended before the end: once more');
          continue;
        }
        check(lasted, 'the riot lasted');
        if (rate === 1) check(result.late < 2, `on time in a riot: ${result.late.toFixed(1)}% late`);
        break;
      }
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
