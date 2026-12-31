// Plays the page of web/dist in headless Chrome as an iPhone with touch, and
// measures its frames. Refer to ../stage2.md.
//
// node check_page.cjs <web/dist> <output folder for the screenshots>
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
const [dist, output] = process.argv.slice(2);
const SCREEN = { width: 393, height: 736 };

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});

const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const problems = [];
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
    if (!ok) problems.push(text);
  };

  const openPage = async (size = SCREEN, density = 3) => {
    const context = await browser.newContext({
      viewport: size,
      deviceScaleFactor: density,
      isMobile: true,
      hasTouch: true,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`HTTP ${response.status()} ${response.url()}`));
    await page.goto(base);
    await page.waitForFunction(() => document.documentElement.dataset.state, null, { timeout: 60000 });
    // the first screen of stage 4
    await page.getByRole('button', { name: '見本の都市で始める' }).tap();
    await page.locator('#start').waitFor({ state: 'hidden' });
    const client = await context.newCDPSession(page);
    return { page, client };
  };

  const { page, client } = await openPage();
  const status = () => page.evaluate(() => ({ ...window.oldcity2k.status }));
  const place = () => page.evaluate(() => (({ x, y, zoom }) => ({ x, y, zoom }))(window.oldcity2k.camera));
  const shot = (name) => page.screenshot({ path: path.join(output, `${name}.png`) });
  const press = (name) => page.getByRole('button', { name, exact: true }).tap();
  const complete = () => page.waitForFunction(() => window.oldcity2k.map.complete, null, { timeout: 20000 });
  // fingers: for each finger the path from the start to the end
  const touch = async (fingers, { steps = 12, pace = 16, rest = 0 } = {}, target = client) => {
    const at = (part) => fingers.map(([x, y, toX, toY], id) => ({ id, x: x + (toX - x) * part, y: y + (toY - y) * part }));
    // the answer to an event takes some frames: a real finger does not wait for it
    const sent = [];
    const send = (type, touchPoints) => sent.push(target.send('Input.dispatchTouchEvent', { type, touchPoints }));
    const begin = Date.now();
    send('touchStart', at(0));
    for (let step = 1; step <= steps; step++) {
      await wait(Math.max(0, begin + step * pace - Date.now()));
      send('touchMove', at(step / steps));
    }
    await wait(rest);
    send('touchEnd', []);
    await Promise.all(sent);
  };
  const near = (a, b, slack) => Math.abs(a - b) <= slack;

  await page.evaluate(() => (window.start = { x: window.oldcity2k.camera.x, y: window.oldcity2k.camera.y }));
  const goHome = () => page.evaluate(() => window.oldcity2k.camera.goTo(window.start.x, window.start.y));

  // time
  const first = await status();
  await shot('page-1-start');
  await wait(3000);
  const later = await status();
  check(later.ageInDays > first.ageInDays, `running at the start: day ${first.ageInDays} -> ${later.ageInDays} in 3 seconds`);
  await press('止める');
  await wait(100);
  const stopped = await status();
  await wait(1500);
  check(JSON.stringify(await status()) === JSON.stringify(stopped), `paused: day ${stopped.ageInDays} stays`);

  await press('速さを選ぶ');
  await wait(100);
  await shot('page-4-speed');
  await press('ふつう');
  await wait(100);
  const label = await page.getByRole('button', { name: '速さを選ぶ' }).textContent();
  check(label === 'ふつう' && !(await page.locator('#speeds').isVisible()), `the button names the speed: ${label}`);
  for (const [name, low, high] of [['ゆっくり', 3, 8], ['ふつう', 8, 13], ['速い', 16, 24], ['最速', 150, 260]]) {
    await press('速さを選ぶ');
    await press(name);
    const before = await status();
    await wait(4000);
    const after = await status();
    const days = after.ageInDays - before.ageInDays;
    check(days >= low && days <= high, `${name}: ${days} days in 4 seconds, funds ${before.funds} -> ${after.funds}, population ${before.population} -> ${after.population}`);
  }
  const bar = await page.locator('#bar').innerText();
  await press('止める');
  await wait(100);
  const now = await status();
  const text = await page.locator('#bar').innerText();
  check(text.includes(`${now.year}年${now.month}月`) && text.includes(now.funds.toLocaleString('en-US')), `the status bar: ${text.replace(/\s+/g, ' ')}`);
  check(bar !== '' && now.ageInDays > first.ageInDays, 'the bar followed the city');
  await press('進める');
  await wait(600);
  check((await status()).ageInDays > now.ageInDays && (await status()).speed === now.speed + 4, 'go on with the last speed');

  // the page is hidden: a new tab in front does not hide it in headless Chrome, so set the state by hand
  const hide = (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  const hidden = await status();
  await wait(1500);
  check((await status()).ageInDays === hidden.ageInDays, 'hidden: no day passes');
  await hide(false);
  await wait(50);
  check((await status()).ageInDays - hidden.ageInDays < 12, 'shown again: the missed time does not run');
  await wait(500);
  check((await status()).ageInDays > hidden.ageInDays, 'shown again: time goes on');
  // the budget of the year changes the funds
  await press('速さを選ぶ');
  await press('最速');
  await page.waitForFunction((year) => window.oldcity2k.status.year > year, (await status()).year, { timeout: 20000 });
  await wait(100);
  const newYear = await status();
  check(newYear.funds !== first.funds, `funds after the year: ${first.funds} -> ${newYear.funds}`);
  await press('止める');

  // one finger
  let from = await place();
  await touch([[300, 300, 180, 220]], { rest: 150 });
  let to = await place();
  // 9 pixels go to the slop
  check(near((to.x - from.x) * from.zoom, 120, 8) && near((to.y - from.y) * from.zoom, 80, 8), `drag by 120, 80: moved by ${((to.x - from.x) * from.zoom).toFixed(1)}, ${((to.y - from.y) * from.zoom).toFixed(1)}`);
  await wait(300);
  check(near((await place()).x, to.x, 0.01), 'a finger that rests before it leaves gives no flick');
  await touch([[300, 300, 100, 300]], { steps: 6 });
  from = await place();
  await wait(1200);
  to = await place();
  await wait(300);
  check(to.x > from.x && (await place()).x === to.x, `flick: ran on by ${((to.x - from.x) * to.zoom).toFixed(0)} CSS pixels and stopped`);
  await complete();

  // two fingers
  await goHome();
  const cityAt = (x, y) => page.evaluate(([x, y]) => window.oldcity2k.camera.toCity(x, y), [x, y]);
  from = await place();
  let under = await cityAt(200, 350);
  await touch([[170, 350, 125, 350], [230, 350, 275, 350]], { rest: 60 });
  await wait(300);
  to = await place();
  let kept = await cityAt(200, 350);
  check(to.zoom === 4 || to.zoom > from.zoom * 1.8, `pinch out: zoom ${from.zoom.toFixed(2)} -> ${to.zoom.toFixed(2)}`);
  check(Math.hypot(kept[0] - under[0], kept[1] - under[1]) * to.zoom < 8, 'the point between the fingers stays');
  await complete();
  await wait(100);
  await shot('page-2-close');
  await touch([[100, 250, 185, 335], [300, 450, 215, 365]], { steps: 30, rest: 60 });
  await wait(300);
  const middle = await place();
  check(middle.zoom < to.zoom / 3, `pinch in: zoom ${to.zoom.toFixed(2)} -> ${middle.zoom.toFixed(2)}`);
  await complete();
  await touch([[150, 300, 250, 400], [250, 300, 350, 400]], { rest: 60 });
  const moved = await place();
  check(near((middle.x - moved.x) * middle.zoom, 100, 12) && near(moved.zoom, middle.zoom, 0.001), 'two fingers move the map without a zoom');

  // buttons
  const zooms = [];
  for (let at = 0; at < 9; at++) {
    await press('縮小');
    await wait(280);
    zooms.push((await place()).zoom);
  }
  check(zooms.at(-1) === zooms.at(-2) && zooms.at(-1) * 4160 <= SCREEN.width + 1, `zoom out: ${zooms.map((zoom) => zoom.toFixed(3)).join(' ')}`);
  check(await page.locator('#toast.on').isVisible(), `at the end: ${await page.locator('#toast').textContent()}`);
  await wait(3000);
  await complete();
  await shot('page-3-whole');
  await touch([[200, 200, 380, 700]], { rest: 60 });
  await touch([[200, 200, 380, 700]], { rest: 60 });
  to = await place();
  check(near(to.x, 2080, 250) && near(to.y, 1430, 250), `the whole city stays on the screen: ${to.x.toFixed(0)}, ${to.y.toFixed(0)}`);
  zooms.length = 0;
  for (let at = 0; at < 9; at++) {
    await press('拡大');
    await wait(280);
    zooms.push((await place()).zoom);
  }
  check(zooms.at(-1) === 4, `zoom in: ${zooms.map((zoom) => zoom.toFixed(3)).join(' ')}`);
  for (let at = 0; at < 8; at++) await touch([[60, 300, 380, 300]], { steps: 4 });
  await wait(1200);
  await complete();
  check(await page.evaluate(() => window.oldcity2k.camera.x > 0), 'the edge of the city holds');

  // the bars
  for (const name of ['土地', '区画', '交通', '電気水道', '施設']) {
    await press(name);
    const title = await page.locator('#sheet.open h2').textContent();
    if (title !== name) problems.push(`sheet: ${title}`);
  }
  await wait(200);
  await shot('page-6-tools');
  await press('メニュー');
  await press('ライセンス');
  await wait(300);
  await shot('page-7-info');
  check(await page.locator('#sheet').getByText('Electronic Arts、Maxis とは関係がありません').isVisible(), 'the licenses show the notices');
  check((await page.locator('#sheet a').count()) === 10, 'and the license links');
  // the licenses leave little of the map to tap
  await press('閉じる');
  await press('情報');
  await wait(300);
  await touch([[200, 200, 200, 200]], { steps: 1 });
  await wait(300);
  check(!(await page.locator('#sheet').isVisible()), 'a tap on the map closes the sheet');

  // every target is at least 44 pixels
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button:not(.corner)')].filter((button) => button.offsetParent && Math.min(button.offsetWidth, button.offsetHeight) < 44).map((button) => button.textContent),
  );
  check(small.length === 0, `buttons under 44 pixels: ${small.length}`);

  // the numbers
  await press('速さを選ぶ');
  await press('速い');
  await press('メニュー');
  await press('設定');
  await wait(300);
  await page.getByRole('switch', { name: '計測の表示' }).tap();
  await press('閉じる');
  await wait(400);
  for (let at = 0; at < 3; at++) await press('縮小').then(() => wait(280));
  await goHome();
  await press('測り直す');
  for (let at = 0; at < 4; at++) {
    await touch([[340, 560, 60, 560]], { steps: 20 });
    await touch([[60, 560, 340, 560]], { steps: 20 });
  }
  await wait(600);
  await shot('page-5-numbers');
  await press('コピー');
  await wait(200);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  check(copied.split('\n').length === 22 && !copied.includes('NaN'), 'the numbers can be copied');
  console.log(copied);

  // after time has passed, the kept pictures match a new paint of everything
  await page.getByRole('button', { name: '計測を閉じる' }).tap();
  for (const zoom of [2, 1, 1 / 2, 1 / 4, 1 / 12]) {
    await page.evaluate((zoom) => {
      const { camera } = window.oldcity2k;
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
    }, zoom);
    await press('速さを選ぶ');
    await press('最速');
    await wait(3000);
    await press('止める');
    await wait(4000);
    const different = await page.evaluate(() => {
      const { map } = window.oldcity2k;
      const canvas = document.querySelector('#map');
      const pixels = () => {
        map.refresh();
        map.draw();
        const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
        const context = copy.getContext('2d', { willReadFrequently: true });
        context.drawImage(canvas, 0, 0);
        return new Uint32Array(context.getImageData(0, 0, copy.width, copy.height).data.buffer);
      };
      const kept = pixels();
      for (const { sheets } of map.layers) sheets.clear();
      map.open = true;
      map.paint(Infinity, 1);
      const fresh = pixels();
      return kept.reduce((sum, pixel, at) => sum + Number(pixel !== fresh[at]), 0);
    });
    check(different === 0, `zoom ${zoom.toFixed(3)}: ${different} pixels differ from a new paint`);
  }

  // frames while the map moves and time passes
  const seconds = 12;
  const measure = async ({ page, client }, { speed, zoom, rate, idle }) => {
    await page.evaluate((zoom) => {
      const { camera } = window.oldcity2k;
      camera.stop();
      camera.goTo(window.start.x, window.start.y);
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
    }, zoom);
    await page.getByRole('button', { name: '速さを選ぶ' }).tap();
    await page.getByRole('button', { name: speed, exact: true }).tap();
    await wait(1500);
    await client.send('Emulation.setCPUThrottlingRate', { rate });
    await wait(500);
    await page.evaluate(() => {
      window.oldcity2k.meter.reset();
      window.frames = { gaps: [], last: 0 };
      window.moves = 0;
      const frame = (now) => {
        if (window.frames.last) window.frames.gaps.push(now - window.frames.last);
        window.frames.last = now;
        // the frames in which the map moved
        if (window.frames.revision !== window.oldcity2k.camera.revision) window.moves++;
        window.frames.revision = window.oldcity2k.camera.revision;
        window.frames.id = requestAnimationFrame(frame);
      };
      window.frames.id = requestAnimationFrame(frame);
    });
    // drags to and fro, across the city and back
    const until = Date.now() + seconds * 1000;
    for (let turn = 0; Date.now() < until; turn++) {
      if (idle) await wait(200);
      else await touch([turn % 4 < 2 ? [350, 500, 50, 350] : [50, 350, 350, 500]], { steps: 50 }, client);
    }
    const result = await page.evaluate(() => {
      cancelAnimationFrame(window.frames.id);
      const { gaps } = window.frames;
      const { work, paint, sync } = window.oldcity2k.meter;
      const { moves } = window;
      const sorted = [...gaps].sort((a, b) => a - b);
      return {
        frames: gaps.length,
        moves,
        gap: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
        gap99: sorted[Math.floor(sorted.length * 0.99)],
        gapMost: sorted.at(-1),
        // the frames on time vary by 0.2 ms
        late: (gaps.filter((gap) => gap > 17).length * 100) / gaps.length,
        work: work.mean,
        workMost: work.most,
        cells: paint.count,
        cell: paint.mean,
        cellMost: paint.most,
        sync: sync.mean,
        syncMost: sync.most,
        sheets: window.oldcity2k.map.sheetCount,
      };
    });
    await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const numbers = Object.entries(result).map(([name, value]) => `${name} ${Number(value.toFixed(2))}`);
    console.log(`${speed}, zoom ${zoom.toFixed(2)}, CPU 1/${rate}${idle ? ', map still' : ''}: ${numbers.join(', ')}`);
  };

  const moving = await openPage();
  await moving.page.evaluate(() => (window.start = { x: window.oldcity2k.camera.x, y: window.oldcity2k.camera.y }));
  for (const rate of [1, 4]) {
    for (const speed of ['速い', '最速']) for (const zoom of [2, 2 / 3, 1 / 3, 1 / 6]) await measure(moving, { speed, zoom, rate });
  }
  await measure(moving, { speed: '停止', zoom: 2, rate: 4 });
  await measure(moving, { speed: '速い', zoom: 2, rate: 4, idle: true });

  // other screens: iPhone SE, and one that lies on its side
  for (const [name, size, density] of [['small', { width: 320, height: 548 }, 2], ['wide', { width: 852, height: 340 }, 3]]) {
    const other = await openPage(size, density);
    await wait(500);
    const cut = await other.page.evaluate(() =>
      [...document.querySelectorAll('#bar *, .tab span')].filter((part) => part.textContent && part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0).map((part) => part.textContent),
    );
    check(cut.length === 0, `${name}: no text is cut ${cut.join(' ')}`);
    await other.page.screenshot({ path: path.join(output, `page-${name}.png`) });
  }

  // the notch and the home indicator of an iPhone that opens the page from the Home Screen
  const notch = await openPage({ width: 393, height: 852 });
  await notch.client.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34 } });
  await wait(500);
  await notch.page.getByRole('button', { name: '情報' }).tap();
  await wait(400);
  await notch.page.screenshot({ path: path.join(output, 'page-notch.png') });

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages, no failed requests');
  process.exitCode = problems.length ? 1 : 0;
})();
