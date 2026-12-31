// The weather on the info sheet, the version on the settings, and the guard against a
// second press on a button that just came, on the page of web/dist in headless Chrome as
// an iPhone with touch. Refer to ../stage7-small.md.
//
// node check_small.cjs <web/dist> <output folder for the screenshots> <city with funds> <lines of the native weather> <commit>
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, city, native, commit] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const WEATHER = ['寒い', '晴れ', '暑い', '霧', '肌寒い', '曇り', '雪', '雨', '強い風', '吹雪', 'ハリケーン', '竜巻'];
const RIOT = 3;
/** Long enough for the guard. */
const LATER = 550;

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

  const openPage = async (size, density, font) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    await context.addInitScript((font) => localStorage.setItem('oldcity2k', JSON.stringify({ font, meter: false })), font);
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
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(LATER);
      },
      open: async (file) => {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'ファイルから開く', exact: true }).first().tap()]);
        await chooser.setFiles(file);
        await page.waitForFunction(() => window.oldcity2k.cities.current);
        await page.evaluate(() => window.oldcity2k.engine.allowDisasters(false));
      },
      /** The middle of a button on the screen. */
      middle: async (selector) => {
        const { x, y, width, height } = await page.locator(selector).boundingBox();
        return [x + width / 2, y + height / 2];
      },
      /** The text of the button at a place, and where the map is. */
      under: ([x, y]) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.innerText.replace(/\s+/g, ' ') ?? '', [x, y]),
      eye: () => page.evaluate(() => `${window.oldcity2k.camera.x} ${window.oldcity2k.camera.y}`),
      tool: () => page.evaluate(() => window.oldcity2k.builder.tool?.tool ?? null),
      tap: ([x, y]) => page.touchscreen.tap(x, y),
      frames: () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))),
      /** Take the road. */
      road: async () => {
        await page.evaluate(() => {
          const { engine, builder } = window.oldcity2k;
          builder.pick(engine.tools().find(({ tool }) => tool === 4) ?? engine.tools()[4]);
        });
        await wait(LATER);
      },
      shot: async (name) => {
        await page.waitForFunction(() => window.oldcity2k.map.complete, null, { timeout: 20000 });
        await wait(300);
        await page.screenshot({ path: path.join(output, `small-${name}.png`) });
      },
      fits: async (selector) => {
        const cut = await page.evaluate((selector) => [...document.querySelectorAll(selector)].filter((part) => part.scrollWidth > part.clientWidth + 1 || part.getBoundingClientRect().right > innerWidth).map((part) => part.textContent), selector);
        if (cut.length) check(false, `${selector} is cut: ${cut}`);
      },
    };
    return own;
  };

  // ---- the numbers of the module against the native ones ----
  where = 'module';
  {
    const own = await openPage({ width: 393, height: 852 }, 1, 'smooth');
    const lines = await own.page.evaluate(async () => {
      const file = await (await fetch('generated-128.SC2')).arrayBuffer();
      const { engine } = window.oldcity2k;
      engine.openCity(file, 1);
      engine.setSpeed(4);
      const lines = [];
      let [now, before] = [0, -1];
      const end = engine.status().ageInDays + 1500;
      while (engine.status().ageInDays < end) {
        while (engine.status().question) engine.answer(false);
        const [weather, age] = [engine.weather(), engine.status().ageInDays];
        if (weather !== before) lines.push(`weather ${age} ${age % 25} ${weather}`);
        before = weather;
        now += 200;
        engine.advance(200, now);
        engine.events();
      }
      engine.setSpeed(1);
      return lines;
    });
    const wanted = fs.readFileSync(native, 'utf8').trim().split('\n').filter((line) => line.startsWith('weather '));
    check(lines.length > 10 && lines.join() === wanted.join(), `${lines.length} changes of the weather in 1500 days, as the native ones`);
    await own.context.close();
  }

  for (const [name, size, density, font] of [
    ['393x852', { width: 393, height: 852 }, 3, 'smooth'],
    ['393x852-dots', { width: 393, height: 852 }, 3, 'pixel'],
    ['375x667', { width: 375, height: 667 }, 2, 'smooth'],
    ['375x667-dots', { width: 375, height: 667 }, 2, 'pixel'],
  ]) {
    where = name;
    const own = await openPage(size, density, font);
    const { page } = own;
    await own.open(city);
    // a question comes by itself a moment later: its buttons wait
    await page.waitForFunction(() => document.querySelector('#sheet.open.fixed'), null, { polling: 'raf' });
    const asked = () => page.evaluate(() => [window.oldcity2k.status.question, document.querySelector('#sheet h2').textContent]);
    const offered = await asked();
    const box = await page.evaluate(() => {
      const { left, width, height } = document.querySelector('#sheet-foot button').getBoundingClientRect();
      // where the button lies after the movement of the sheet
      return [left + width / 2, document.querySelector('#tools').getBoundingClientRect().top - 10 - height / 2];
    });
    // it is still on its way up
    await page.waitForFunction(([x, y]) => document.elementFromPoint(x, y)?.closest('#sheet-foot button'), box, { polling: 'raf' });
    const over = await own.under(box);
    await own.tap(box);
    await own.frames();
    check(offered[0] > 0 && (await asked()).join() === offered.join(), `a press at once on 「${over}」 does not answer a question that just came: ${offered}`);
    await wait(LATER);
    const answers = await own.under(box);
    await own.tap(box);
    await wait(LATER);
    check((await asked())[0] !== offered[0], `a press after a while on 「${answers}」 answers it`);
    if (await page.evaluate(() => window.oldcity2k.status.speed !== 1)) await own.press('止める');

    // ---- the weather ----
    await page.locator('.tab').last().tap();
    await wait(LATER);
    const line = () => page.locator('.weather').innerText();
    const now = () => page.evaluate(() => window.oldcity2k.engine.weather());
    check((await line()) === `今の天気: ${WEATHER[await now()]}`, `the sheet: ${await line()}, number ${await now()}`);
    check(await page.evaluate(() => document.querySelector('#sheet-body .stack').firstElementChild.className === 'weather'), 'it is the first line');
    if (name === '393x852' || name === '375x667-dots') await own.shot(`${name}-weather`);
    const seen = new Set();
    let right = true;
    for (let month = 0; month < 24; month++) {
      await page.evaluate((month) => {
        const { engine } = window.oldcity2k;
        const end = engine.status().ageInDays + 25;
        engine.setSpeed(4);
        for (let turn = 0; engine.status().ageInDays < end; turn++) {
          engine.advance(50, performance.now() + (month * 1000 + turn) * 50);
          if (engine.status().question) engine.answer(false);
        }
        engine.setSpeed(1);
      }, month);
      await own.frames();
      right &&= (await line()) === `今の天気: ${WEATHER[await now()]}`;
      seen.add(await line());
    }
    check(right && seen.size > 3, `the open sheet follows for 24 months: ${[...seen].map((text) => text.slice(6)).join(', ')}`);
    let named = 0;
    for (let number = 0; number < 12; number++) {
      await page.evaluate((number) => (window.oldcity2k.engine.weather = () => number), number);
      await own.frames();
      named += Number((await line()) === `今の天気: ${WEATHER[number]}`);
      await own.fits('.weather');
    }
    check(named === 12, `${named} of 12 numbers show their names`);
    await page.evaluate(() => delete window.oldcity2k.engine.weather);
    await own.press('閉じる');

    // ---- the version ----
    await own.press('メニュー');
    await own.press('設定');
    const version = await page.locator('.version').innerText();
    const [, shown, time] = /^このページの版: ([0-9a-f]{7})\((\d{4}-\d\d-\d\d \d\d:\d\d) UTC に作成\)$/.exec(version) ?? [];
    const age = Date.now() - Date.parse(`${time?.replace(' ', 'T')}:00Z`);
    check(shown === commit.slice(0, 7) && age >= 0 && Math.abs(age - (Date.now() - fs.statSync(path.join(dist, 'main.js')).mtimeMs)) < 120000, `the settings: ${version}`);
    await own.fits('.version');
    await page.locator('.version').scrollIntoViewIfNeeded();
    if (name === '393x852' || name === '375x667-dots') await own.shot(`${name}-version`);
    await own.press('閉じる');

    // ---- the second press ----
    const place = await page.evaluate(() => {
      const { engine, camera } = window.oldcity2k;
      const at = engine.tileAt(camera.x, camera.y) ?? engine.cityCenter();
      engine.allowDisasters(true);
      return at;
    });
    // a disaster that comes by itself while a tool is chosen
    await own.road();
    const tools = await own.tool();
    const dock = await own.middle('#dock .ghost:visible');
    check(tools !== null && (await own.under(dock)) === 'やめる', `a tool is chosen: ${tools}`);
    const started = await page.evaluate(([place, riot]) => {
      const { engine } = window.oldcity2k;
      const done = engine.startDisaster(riot, place);
      engine.setSpeed(1);
      return done;
    }, [place, RIOT]);
    // the button reads the status again
    await page.locator('#layers button').tap();
    await page.locator('#layers button').tap();
    await page.evaluate(() => document.querySelector('.speed-toggle').click());
    await page.waitForFunction(() => !document.querySelector('#alert').hidden, null, { polling: 'raf' });
    await own.frames();
    const unit = await own.middle('.unit[data-unit="1"]');
    await own.tap(unit);
    await own.frames();
    check(started && (await own.tool()) === tools, 'a press on a unit of a strip that just came does nothing');
    await page.evaluate(() => document.querySelector('.speed-toggle').click());
    await wait(LATER);
    check((await page.evaluate(() => window.oldcity2k.status.disaster)) === RIOT, 'the riot goes on');

    // やめる, and then 場所を見る at the same place
    for (const gap of [0, 60, 120, 180]) {
      if ((await own.tool()) === null) await own.road();
      const leave = await own.middle('#dock .ghost:visible');
      // far from the riot, so that a press on 場所を見る moves the map
      await page.evaluate(() => (window.oldcity2k.camera.stop(), window.oldcity2k.camera.pan(900, 500)));
      await wait(200);
      const eye = await own.eye();
      await own.tap(leave);
      await wait(gap);
      await own.tap(leave);
      const under = await own.under(leave);
      await wait(150);
      check((await own.tool()) === null && (await own.eye()) === eye, `やめる twice, ${gap} ms between them: the map stays, and at the place is now 「${under}」`);
      if (gap === 0) {
        check(under === '場所を見る', 'the other button did come to that place');
        if (name === '393x852') await own.shot(`${name}-alert`);
      }
      await wait(LATER);
      if (gap === 180) {
        await own.tap(leave);
        await wait(200);
        check((await own.eye()) !== eye, 'a press after a while moves the map');
      }
    }

    // a message with a button that just came
    const tell = async () => {
      await page.evaluate((place) => {
        const { news, status } = window.oldcity2k;
        news.tell(status.ageInDays, `知らせ ${performance.now()}`, place);
      }, { x: 5, y: 5 });
      await page.waitForFunction(() => document.querySelector('#toast.on button'), null, { polling: 'raf' });
      return page.evaluate(() => {
        const { left, top, width, height } = document.querySelector('#toast button').getBoundingClientRect();
        return [left + width / 2, top + height / 2];
      });
    };
    await page.waitForFunction(() => !document.querySelector('#toast.on'));
    const far = await own.eye();
    const button = await tell();
    await own.tap(button);
    await own.frames();
    check((await own.eye()) === far, 'a press on the button of a message that just came does nothing');
    await wait(LATER);
    await own.tap(button);
    await wait(200);
    check((await own.eye()) !== far, 'a press after a while moves the map');
    await wait(LATER);

    // 確定, and then やめる at the same place
    await own.road();
    const site = await page.evaluate(() => {
      const { engine, camera, builder } = window.oldcity2k;
      for (let x = 20; x < 108; x++) for (let y = 20; y < 108; y++) {
        if (engine.plan(builder.tool.tool, { x, y }, { x, y }).state !== 1) continue;
        camera.stop();
        const corners = engine.tileCorners(x, y);
        camera.goTo((corners[1][0] + corners[3][0]) / 2, (corners[0][1] + corners[2][1]) / 2);
        return camera.toScreen(camera.x, camera.y);
      }
    });
    await own.tap(site);
    await wait(LATER);
    const confirm = await own.middle('#confirm');
    const funds = () => page.evaluate(() => window.oldcity2k.engine.status().funds);
    const before = await funds();
    await own.tap(confirm);
    await own.frames();
    const then = await own.under(confirm);
    await own.tap(confirm);
    await wait(150);
    check((await funds()) < before && then === 'やめる' && (await own.tool()) === tools, `確定 twice builds, and the tool stays; at the place is now 「${then}」`);
    await wait(LATER);
    await own.tap(confirm);
    await wait(150);
    check((await own.tool()) === null, 'a press after a while leaves the tool');

    // the choices of one row: the row moves, and the next choice lies where the last one was
    await own.press('情報');
    await page.locator('.menu-entry[data-page="graphs"]').tap();
    await wait(LATER);
    const graph = () => page.locator('.chips [aria-checked=true]').innerText();
    const names = await page.locator('.chips button').allInnerTexts();
    let [followed, onLast] = [0, 0];
    let area = null;
    for (const label of names) {
      const chip = page.getByRole('radio', { name: label, exact: true });
      await chip.scrollIntoViewIfNeeded();
      const { x, y, width, height } = await chip.boundingBox();
      const spot = [x + width / 2, y + height / 2];
      onLast += Number(area !== null && spot[0] > area.x && spot[0] < area.x + area.width);
      await own.tap(spot);
      area = { x, width };
      await own.frames();
      followed += Number((await graph()) === label);
    }
    check(followed === names.length && onLast > 0, `${followed} of ${names.length} quick presses on the kinds of the graph count, ${onLast} of them at the place of the one before`);
    await wait(LATER);
    await own.press('閉じる');

    // the same button again is no other button, and the keyboard has no place
    await wait(LATER);
    const zoom = () => page.evaluate(() => window.oldcity2k.camera.zoom);
    const plus = await own.middle('#zoom button:last-child');
    const zoomed = await zoom();
    await own.tap(plus);
    await wait(60);
    await own.tap(plus);
    await wait(700);
    check((await zoom()) < zoomed / 1.9, `two quick presses on 縮小 count twice: ${zoomed} to ${await zoom()}`);
    await page.locator('.tab').last().focus();
    await page.keyboard.press('Enter');
    await wait(300);
    check((await page.locator('#sheet h2').textContent()) === '情報', 'the keyboard presses a button');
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
