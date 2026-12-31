// Plays the first screen, the menu, the saves, new cities and the fonts of
// web/dist in headless Chrome, as an iPhone with touch. It also measures the
// memory after many cities, and the frames while the page saves. Refer to
// ../stage4.md.
//
// node check_page.cjs <web/dist> <output folder for the screenshots> <city with a fire> [quick]
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, fireCity, quick] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const requests = [];
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  requests.push(url);
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const FONT = /woff2$/;
const TRIES = 30;

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  // without UTF-8 this Chrome cannot name a file in Japanese
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };

  const openContext = (size, density) => browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true, acceptDownloads: true });
  const openPage = async (context, name) => {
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
      reload: async () => {
        await page.reload();
        await ready();
      },
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(280);
      },
      menu: async (label) => {
        await own.press('メニュー');
        if (label) await own.press(label);
      },
      status: () => page.evaluate(() => ({ ...window.oldcity2k.engine.status() })),
      current: () => page.evaluate(() => ({ ...window.oldcity2k.cities.current })),
      hash: () =>
        page.evaluate(() => {
          let hash = 0;
          for (const part of Object.values(window.oldcity2k.engine.saveGame())) for (const byte of part) hash = (hash * 31 + byte) | 0;
          return hash;
        }),
      stored: () => page.evaluate(() => window.oldcity2k.cities.store.list().then((list) => list.map(({ id, name, year, month, funds, city }) => ({ id, name, year, month, funds, bytes: city.length })))),
      toast: () => page.locator('#toast').textContent(),
      title: async () => ((await page.locator('#sheet.open').count()) ? page.locator('#sheet h2').textContent() : ''),
      /** Build a straight road of 4 tiles with fingers. It gives its cost. */
      road: async () => {
        await own.press('交通');
        await page.locator('[data-tool="72"]').tap();
        await wait(300);
        const at = await page.evaluate(() => {
          const { engine, camera } = window.oldcity2k;
          const { edge } = engine.status();
          const middle = ({ x, y }) => [0, 1].map((axis) => engine.tileCorners(x, y).reduce((sum, corner) => sum + corner[axis] / 4, 0));
          for (let away = 0; away < edge * edge; away++) {
            const a = { x: (Math.floor(away / edge) + edge / 2) % (edge - 4), y: (away + edge / 2) % edge };
            const b = { x: a.x + 3, y: a.y };
            const plan = engine.plan(72, a, b);
            if (plan.state !== 1 || plan.placed !== 4 || plan.tiles.some((tile) => tile.mark !== 1)) continue;
            // a hill can hide a tile, and a slope has its middle elsewhere
            const flat = [0, 1, 2, 3].every((step) => {
              const corners = engine.tileCorners(a.x + step, a.y);
              const seen = engine.tileAt(...middle({ x: a.x + step, y: a.y }));
              return corners[1][1] === corners[3][1] && corners[2][1] - corners[0][1] === 16 && seen?.x === a.x + step && seen.y === a.y;
            });
            if (!flat) continue;
            camera.stop();
            camera.zoomAt(2, camera.middleX, camera.middleY);
            const [from, to] = [middle(a), middle(b)];
            camera.goTo((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 40 / camera.zoom);
            return { a, from: camera.toScreen(...from), to: camera.toScreen(...to), cost: plan.cost };
          }
          return null;
        });
        await page.touchscreen.tap(...at.from);
        await wait(80);
        await page.touchscreen.tap(...at.to);
        await wait(80);
        if (!(await page.locator('#confirm').isEnabled())) {
          await page.screenshot({ path: path.join(output, 'road-failed.png') });
          throw new Error(`no road: ${JSON.stringify(at)}`);
        }
        await own.press('確定');
        await own.press('やめる');
        own.roadAt = at.a;
        return at.cost;
      },
      isRoad: () => page.evaluate(({ x, y }) => [0, 1, 2, 3].every((step) => { const { building } = window.oldcity2k.engine.query(x + step, y); return building >= 29 && building < 44; }), own.roadAt),
      /** Let at least a month pass at the highest speed, then stop. */
      run: async (days = 80) => {
        const { ageInDays } = await own.status();
        await own.press('速さを選ぶ');
        await own.press('最速');
        await page.waitForFunction((day) => window.oldcity2k.status.ageInDays >= day, ageInDays + days, { timeout: 30000 });
        await own.press('止める');
      },
      choose: async (file) => {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'ファイルから開く', exact: true }).first().tap()]);
        await chooser.setFiles(file);
        await wait(900);
      },
      /** No text is cut, nothing is wider than the screen, and every button is large enough. */
      fits: async (what) => {
        const bad = await page.evaluate(() => {
          const seen = [...document.querySelectorAll('button, button *, h1, h2, h3, p, b, small, span, output, dt, dd, input')].filter((part) => {
            const box = part.getBoundingClientRect();
            return part.offsetParent && box.width && getComputedStyle(part).visibility === 'visible';
          });
          const cut = seen.filter((part) => part.textContent.trim() && part.clientWidth && part.scrollWidth > part.clientWidth + 1);
          const wide = seen.filter((part) => part.getBoundingClientRect().right > innerWidth + 0.5 || part.getBoundingClientRect().left < -0.5);
          const small = seen.filter((part) => part.matches('button:not(.corner)') && Math.min(part.offsetWidth, part.offsetHeight) < 44);
          return [...cut, ...wide, ...small].map((part) => `${part.tagName} ${part.textContent.slice(0, 24)}`);
        });
        check(bad.length === 0, `${what}: no text is cut and no button is small ${bad.join(' | ')}`);
      },
      shot: async (picture) => {
        await page.waitForFunction(() => window.oldcity2k.map.complete || !document.querySelector('#founding').hidden, null, { timeout: 20000 });
        await wait(300);
        await page.screenshot({ path: path.join(output, `${name}-${picture}.png`) });
      },
    };
    return own;
  };
  const picture = (own) => own.page.evaluate(() => {
    const shown = document.querySelector('#founding canvas');
    const canvas = Object.assign(document.createElement('canvas'), { width: shown.width, height: shown.height });
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(shown, 0, 0);
    let hash = 0;
    for (const pixel of new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer)) hash = (hash * 31 + pixel) | 0;
    return hash;
  });
  const slide = (own, label, value) => own.page.getByRole('slider', { name: label }).evaluate((input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, String(value));

  for (const [name, size, density] of [['small', { width: 375, height: 549 }, 2], ['page', { width: 393, height: 736 }, 3]]) {
    where = name;
    requests.length = 0;
    const context = await openContext(size, density);
    const own = await openPage(context, name);
    const { page } = own;

    // the first screen
    check((await page.locator('#start').isVisible()) && (await page.getByRole('button', { name: '保存した都市を開く' }).count()) === 0, 'without a save the first screen shows');
    check((await own.stored()).length === 0, 'and nothing is saved yet');
    await own.fits('first screen');
    await own.shot('start');
    await own.press('ライセンス');
    check((await own.title()) === 'ライセンス', 'the licenses open there');
    await own.shot('start-licenses');
    await own.press('閉じる');
    await own.press('見本の都市で始める');
    check(!(await page.locator('#start').isVisible()) && (await own.current()).name === '見本の都市', 'the sample city opens');
    check((await own.status()).speed === 3, 'and its time runs');
    await own.press('止める');
    await own.shot('map');

    // a road stays
    let before = await own.status();
    const cost = await own.road();
    let now = await own.status();
    check(before.funds - now.funds === cost && (await own.isRoad()), `a road for $${cost}`);
    let hash = await own.hash();
    const place = () => page.evaluate(() => { const { x, y, zoom } = window.oldcity2k.camera; return [x, y, zoom].map((value) => value.toFixed(2)).join(' '); });
    let eye = await place();
    await own.reload();
    check(!(await page.locator('#start').isVisible()), 'after a reload the city opens at once');
    check((await own.hash()) === hash && (await own.isRoad()) && (await own.status()).funds === now.funds, `the same bytes, the road and $${now.funds}`);
    check((await place()) === eye, `the same place of the map: ${eye}`);
    check((await own.status()).speed === 1, 'the time still stands');
    await own.run(100);
    hash = await own.hash();
    now = await own.status();
    await own.reload();
    check((await own.hash()) === hash, `the same after months: ${now.year}/${now.month}, population ${now.population}`);
    // the automatic save alone, without a page that goes away
    await own.run(60);
    await wait(5200);
    const saved = (await own.stored())[0];
    const live = await own.status();
    check((live.year - saved.year) * 12 + live.month - saved.month <= 1, `saved by itself at ${saved.year}/${saved.month}, the city is at ${live.year}/${live.month}`);
    await own.press('進める');
    await wait(600);
    check((await own.status()).ageInDays > live.ageInDays, 'time goes on');
    await own.press('止める');

    // a new city
    await own.menu();
    check((await own.title()) === 'メニュー', 'the menu opens');
    await own.fits('menu');
    await own.shot('menu');
    await own.press('新しい都市');
    const pictures = [await picture(own)];
    const changed = async (text) => {
      await wait(400);
      pictures.push(await picture(own));
      check(pictures.at(-1) !== pictures.at(-2), text);
    };
    await own.fits('new city');
    await own.shot('new');
    await page.getByRole('switch', { name: '海' }).tap();
    await changed('the sea changes the picture');
    await page.getByRole('switch', { name: '川' }).tap();
    await changed('the river too');
    for (const label of ['山の量', '水の量', '木の量']) {
      await slide(own, label, 40);
      await changed(`${label} by its slider`);
    }
    await own.press('山の量を減らす');
    check((await page.getByRole('slider', { name: '山の量' }).inputValue()) === '35', 'the button beside the slider: 40 -> 35');
    await changed('and its picture');
    await own.press('地形を作り直す');
    await changed('another terrain');
    await page.locator('#founding .name-input').fill('みなと市');
    await page.getByRole('radio', { name: 'ふつう' }).tap();
    // the next one scrolls to the same place: too quick for a finger (../stage7-small.md)
    await wait(300);
    await page.getByRole('radio', { name: '1950年' }).tap();
    await own.shot('new-more');
    await own.press('この地形で始める');
    await wait(500);
    now = await own.status();
    check(now.funds === 10000 && now.year === 1950 && now.population === 0 && (await own.current()).name === 'みなと市', `it begins with $${now.funds} in ${now.year}`);
    check(!(await page.locator('#founding').isVisible()), 'the map shows');
    await own.press('止める');
    await own.shot('new-map');
    before = now;
    const roadCost = await own.road();
    check(before.funds - (await own.status()).funds === roadCost && (await own.isRoad()), 'a road in the new city');
    await page.touchscreen.tap(size.width / 2, size.height * 0.45);
    await wait(300);
    check((await page.locator('#sheet .query').count()) === 1, `a query in the new city: ${await own.title()}`);
    await own.press('閉じる');
    const harbor = await own.hash();
    await own.reload();
    check((await own.current()).name === 'みなと市' && (await own.hash()) === harbor, 'the Japanese name and the city stay after a reload');
    await own.menu();
    check((await page.locator('.city-head').innerText()).includes('みなと市'), 'the name is in the menu');

    // two cities
    await own.press('都市の一覧');
    let names = await page.locator('.city b').allTextContents();
    check(names.join() === 'みなと市,見本の都市', `the list: ${names}`);
    await own.fits('list');
    await own.shot('list');
    const goTo = async (city) => {
      if ((await own.title()) !== '都市の一覧') await own.menu('都市の一覧');
      await page.locator('.city', { has: page.locator('b', { hasText: new RegExp(`^${city}$`) }) }).locator('.city-open').tap();
      await wait(500);
    };
    const sample = (await own.stored()).find((city) => city.name === '見本の都市');
    await goTo('見本の都市');
    check((await own.current()).name === '見本の都市' && (await own.status()).funds === sample.funds, 'the other city opens with its funds');
    await own.road();
    const sampleHash = await own.hash();
    await goTo('みなと市');
    check((await own.hash()) === harbor, 'back in the first one: it is unchanged');
    await goTo('見本の都市');
    check((await own.hash()) === sampleHash && (await own.isRoad()), 'and the road of the other one stayed');

    // a copy, a name, and a removal
    await own.menu('都市の一覧');
    await page.locator('.city').first().getByRole('button', { name: '複製を残す' }).tap();
    await wait(500);
    names = await page.locator('.city b').allTextContents();
    check(names.includes('見本の都市の写し') && names.length === 3, `a copy: ${names}`);
    await own.press('閉じる');
    await own.run(50);
    await goTo('見本の都市の写し');
    check((await own.hash()) === sampleHash, 'the copy is the city of that moment');
    await own.menu();
    await page.locator('.city-head').tap();
    await wait(300);
    await own.shot('rename');
    await page.locator('#sheet .name-input').fill('  川の<b>街  ');
    await own.press('決める');
    check((await page.locator('.city-head b').textContent()) === '川の<b>街', 'the new name is a plain text');
    await own.press('都市の一覧');
    await page.locator('.city.on').getByRole('button', { name: '削除' }).tap();
    await wait(300);
    await own.shot('remove');
    check((await page.locator('#sheet .question').textContent()).includes('川の<b>街'), 'a removal asks first');
    await own.press('やめる');
    check((await own.stored()).length === 3, 'and leaves the city after やめる');
    await page.locator('.city.on').getByRole('button', { name: '削除' }).tap();
    await wait(300);
    await page.locator('#sheet .pair .danger').tap();
    await wait(600);
    check((await own.stored()).length === 2 && (await own.current()).name === '見本の都市', `after the removal of the open city another one opens: ${await own.toast()}`);
    await wait(5500);
    check((await own.stored()).length === 2, 'and the removed one does not come back');
    await own.press('閉じる');

    // files
    await own.menu();
    const [download] = await Promise.all([page.waitForEvent('download'), own.press('ファイルに書き出す')]);
    const exported = path.join(output, 'exported.sc2');
    await download.saveAs(exported);
    check(download.suggestedFilename() === '見本の都市.sc2', `the file: ${download.suggestedFilename()}, ${fs.statSync(exported).size} bytes`);
    const plain = await page.evaluate(() => [...window.oldcity2k.engine.saveCity()]);
    check(Buffer.from(plain).equals(fs.readFileSync(exported)), 'it holds the city');
    const [source] = [await own.status()];
    await own.press('閉じる');
    await goTo('みなと市');
    await own.menu();
    const imported = path.join(output, '見本の都市.sc2');
    fs.renameSync(exported, imported);
    await own.choose(imported);
    now = await own.status();
    check(['year', 'month', 'day', 'funds', 'population'].every((key) => now[key] === source[key]) && (await own.stored()).length === 3, `the file opens as the same city: ${await own.toast()}`);
    // power and water are measured again at the opening, so XBIT, and nothing else, may differ
    const other = await page.evaluate(() => [...window.oldcity2k.engine.saveCity()]);
    const chunks = (bytes) => {
      const file = Buffer.from(bytes);
      const all = {};
      for (let at = 12; at < file.length; at += 8 + file.readUInt32BE(at + 4)) all[file.toString('latin1', at, at + 4)] = file.toString('base64', at + 8, at + 8 + file.readUInt32BE(at + 4));
      return all;
    };
    const [one, two] = [chunks(plain), chunks(other)];
    const different = Object.keys(one).filter((id) => one[id] !== two[id]);
    check(Object.keys(one).length > 15 && different.every((id) => id === 'XBIT'), `${Object.keys(one).length} chunks, different: ${different}`);
    // broken files
    const current = await own.current();
    hash = await own.hash();
    const bytes = fs.readFileSync(imported);
    for (const [title, file, reason] of [
      ['a text', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('Hello, this is no city file.') }, 'ではありません'],
      ['an empty file', { name: 'b.sc2', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) }, 'ではありません'],
      ['a picture', path.join(dist, 'icon-512.png'), 'ではありません'],
      ['half a city', { name: 'c.sc2', mimeType: 'application/octet-stream', buffer: bytes.subarray(0, 30000) }, '壊れています'],
      ['a large file', { name: 'd.sc2', mimeType: 'application/octet-stream', buffer: Buffer.alloc(5 << 20) }, 'ではありません'],
    ]) {
      await own.menu();
      await own.choose(file);
      const said = (await page.locator('#sheet-body').innerText()).replace(/\s+/g, ' ');
      check(said.includes(reason) && (await own.hash()) === hash && (await own.current()).id === current.id, `${title} is refused: ${said}`);
      if (title === 'half a city') await own.shot('refused');
      await page.locator('#sheet-close').tap();
      await wait(250);
    }
    check((await own.stored()).length === 3, 'and nothing was added to the list');

    // a disaster
    await own.menu();
    await own.choose(fireCity);
    await own.press('速さを選ぶ');
    await own.press('速い');
    await page.waitForFunction(() => window.oldcity2k.status.disaster, null, { timeout: 60000 });
    await wait(300);
    await own.press('止める');
    now = await own.status();
    await own.menu();
    await own.press('ファイルに書き出す');
    check((await own.toast()).includes('災害の間は'), `no export in a disaster: ${await own.toast()}`);
    await own.press('閉じる');
    hash = await own.hash();
    await own.reload();
    const after = await own.status();
    const days = (status) => `disaster ${status.disaster} on day ${status.ageInDays}, speed ${status.speed}`;
    check(after.disaster === now.disaster && now.disaster > 0 && (await own.hash()) === hash, `a reload in a disaster: ${days(now)} -> ${days(after)}`);
    await own.press('進める');
    await wait(500);
    check((await own.status()).disaster === now.disaster, 'and burns on');
    await own.press('止める');

    // the settings
    check(!requests.some((url) => FONT.test(url)), 'with the smooth font no font file was fetched');
    await own.menu('設定');
    await own.fits('settings');
    await own.shot('settings');
    await page.getByRole('radio', { name: 'ドット' }).tap();
    await page.waitForFunction(() => document.fonts.check('700 12px "Old City Pixel"') && [...document.fonts].filter((font) => font.status === 'loaded').length === 2);
    check(requests.filter((url) => FONT.test(url)).length === 2, 'the font made of dots: two files');
    await wait(200);
    const family = () => page.evaluate(() => [getComputedStyle(document.querySelector('#date')).fontFamily.includes('Old City Pixel'), getComputedStyle(document.querySelector('#date')).fontSize].join());
    check((await family()) === 'true,12px', 'the whole page has it at once');
    await own.fits('settings with dots');
    await own.shot('dots-settings');
    await page.getByRole('switch', { name: '計測の表示' }).tap();
    await own.press('閉じる');
    check(await page.locator('#meter').isVisible(), 'the numbers show');
    await wait(700);
    await own.fits('numbers with dots');
    await own.reload();
    check((await family()) === 'true,12px' && (await page.locator('#meter').isVisible()), 'both settings stay after a reload');
    await own.press('計測を閉じる');

    // every screen with dots
    await goTo('見本の都市');
    await wait(3000);
    await own.fits('map with dots');
    await own.shot('dots-map');
    for (const tab of ['土地', '区画', '交通', '電気水道', '施設', '情報']) {
      await own.press(tab);
      await own.fits(`${tab} with dots`);
      if (tab === '交通' || tab === '区画') await own.shot(`dots-tools-${tab === '交通' ? 'traffic' : 'zones'}`);
      await own.press('閉じる');
    }
    await own.press('交通');
    await page.locator('[data-tool="72"]').tap();
    await wait(300);
    await own.fits('tool bar with dots');
    // the picture of a plan
    await page.evaluate(() => {
      const { engine, camera } = window.oldcity2k;
      const { edge } = engine.status();
      for (let at = 0; at < edge * edge; at++) {
        const a = { x: (Math.floor(at / edge) + edge / 2) % (edge - 5), y: (at + edge / 2) % (edge - 4) };
        const b = { x: a.x + 4, y: a.y + 2 };
        const plan = engine.plan(72, a, b);
        if (plan.state !== 1 || plan.span || plan.tiles.some((tile) => tile.mark !== 1)) continue;
        const middle = ({ x, y }) => [0, 1].map((axis) => engine.tileCorners(x, y).reduce((sum, corner) => sum + corner[axis] / 4, 0));
        const [from, to] = [middle(a), middle(b)];
        camera.goTo((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 30);
        window.places = [camera.toScreen(...from), camera.toScreen(...to)];
        return;
      }
    });
    for (const [x, y] of await page.evaluate(() => window.places)) {
      await page.touchscreen.tap(x, y);
      await wait(100);
    }
    check(await page.locator('#confirm').isEnabled(), `a plan with dots: ${(await page.locator('#dock').innerText()).replace(/\s+/g, ' ')}`);
    await own.fits('plan with dots');
    await own.shot('dots-plan');
    await own.press('取消');
    await own.press('やめる');
    await page.touchscreen.tap(size.width / 2 - 20, size.height * 0.4);
    await wait(300);
    await own.fits('query with dots');
    await own.shot('dots-query');
    await own.press('閉じる');
    await own.menu();
    await own.fits('menu with dots');
    await own.shot('dots-menu');
    await own.press('都市の一覧');
    await own.fits('list with dots');
    await own.shot('dots-list');
    await own.press('戻る');
    await own.press('ライセンス');
    await own.fits('licenses with dots');
    await own.shot('dots-licenses');
    await own.press('戻る');
    await own.press('新しい都市');
    await wait(300);
    await own.fits('new city with dots');
    await own.shot('dots-new');
    await own.press('やめる');
    check((await own.current()).name === '見本の都市', 'やめる leaves the open city');

    // the licenses
    await own.menu('設定');
    await page.getByRole('radio', { name: 'なめらか' }).tap();
    check((await family()).startsWith('false'), 'back to the smooth font');
    await own.press('戻る');
    await own.press('ライセンス');
    await own.shot('licenses');
    const links = await page.locator('#sheet a').evaluateAll((all) => all.map((link) => link.href));
    const files = links.filter((link) => link.startsWith(base));
    for (const link of files) {
      const response = await context.request.get(link);
      check(response.ok() && (await response.text()).length > 200, `${link.slice(base.length)} opens`);
    }
    check(files.length === 6 && links.length === 10, `${links.length} links, ${files.length} of them documents of the site`);
    await own.press('閉じる');

    // the last city goes: the first screen again
    for (let left = (await own.stored()).length; left > 0; left--) {
      if ((await own.title()) !== '都市の一覧') await own.menu('都市の一覧');
      await page.locator('.city').last().getByRole('button', { name: '削除' }).tap();
      await wait(300);
      await page.locator('#sheet .pair .danger').tap();
      await wait(600);
    }
    check((await page.locator('#start').isVisible()) && (await own.stored()).length === 0, 'without a city the first screen shows again');
    await own.reload();
    check(await page.locator('#start').isVisible(), 'also after a reload');

    // the engine stopped in the visit before
    await own.press('見本の都市で始める');
    await wait(300);
    await page.evaluate(() => localStorage.setItem('oldcity2k-stopped', '1'));
    await own.reload();
    check(await page.getByRole('button', { name: '保存した都市を開く' }).isVisible(), 'after a stop the saved city does not open by itself');
    await own.fits('first screen with a save');
    await own.shot('start-stopped');
    await own.press('保存した都市を開く');
    await page.locator('.city-open').tap();
    await wait(400);
    check((await own.current()).name === '見本の都市' && !(await page.locator('#start').isVisible()), 'it opens from the list');
    await context.close();

    // a browser that saves nothing
    const closed = await openContext(size, density);
    await closed.addInitScript(() => {
      IDBFactory.prototype.open = () => {
        throw new DOMException('Not here', 'SecurityError');
      };
    });
    const without = await openPage(closed, name);
    await without.press('見本の都市で始める');
    check((await without.toast()).includes('保存できませんでした'), `without a database: ${await without.toast()}`);
    await without.shot('not-saved');
    const day = (await without.status()).ageInDays;
    await wait(1500);
    check((await without.status()).ageInDays > day, 'and the game goes on');
    await without.menu();
    check((await without.page.locator('.city-head').innerText()).includes('保存できていません'), 'the menu tells it');
    await without.press('新しい都市');
    await without.press('この地形で始める');
    check((await without.title()) === '保存できていません', 'a new city asks first');
    check(await without.page.locator('#sheet').evaluate((sheet) => { const box = sheet.getBoundingClientRect(); return sheet.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 30)); }), 'and the question lies on top');
    await without.press('続ける');
    await wait(400);
    check((await without.current()).name === '新しい都市', 'and then begins');
    await closed.close();
  }

  // the memory after many cities
  where = 'memory';
  const context = await openContext({ width: 393, height: 736 }, 3);
  const own = await openPage(context, 'memory');
  const memory = async () => ((await own.page.evaluate(() => window.oldcity2k.engine.memoryBytes)) / 2 ** 20).toFixed(1);
  const sizes = [`start ${await memory()}`];
  await own.press('見本の都市で始める');
  await wait(1000);
  sizes.push(`sample ${await memory()}`);
  for (let turn = 1; turn <= TRIES; turn++) {
    await own.menu('新しい都市');
    await own.press('この地形で始める');
    if (turn % 10 === 0) sizes.push(`${turn} new ${await memory()}`);
  }
  for (let turn = 1; turn <= TRIES; turn++) {
    await own.menu('都市の一覧');
    await own.page.locator('.city').last().locator('.city-open').tap();
    await wait(200);
    if (turn % 10 === 0) sizes.push(`${turn} opened ${await memory()}`);
  }
  check(Number(await memory()) < 80, `MiB: ${sizes.join(', ')}`);

  if (!quick) {
    // the frames while the page saves
    where = 'frames';
    const client = await context.newCDPSession(own.page);
    await own.menu('都市の一覧');
    await own.page.locator('.city', { hasText: '見本の都市' }).locator('.city-open').tap();
    await wait(500);
    await own.press('速さを選ぶ');
    await own.press('最速');
    await own.page.evaluate(() => (window.tick = window.oldcity2k.cities.tick));
    for (const rate of [1, 4]) {
      for (const saving of [false, true, false, true]) {
        await own.page.evaluate((saving) => {
          const { cities } = window.oldcity2k;
          cities.tick = saving ? window.tick : () => undefined;
        }, saving);
        await client.send('Emulation.setCPUThrottlingRate', { rate });
        await wait(1500);
        const result = await own.page.evaluate(async () => {
          const { cities, meter } = window.oldcity2k;
          const saves = cities.saves;
          const save = cities.save.bind(cities);
          let longest = 0;
          cities.save = () => {
            const begin = performance.now();
            const done = save();
            longest = Math.max(longest, performance.now() - begin);
            return done;
          };
          meter.reset();
          const gaps = [];
          await new Promise((resolve) => {
            let last = 0;
            const begin = performance.now();
            const frame = (now) => {
              if (last) gaps.push(now - last);
              last = now;
              if (now - begin < 20000) requestAnimationFrame(frame);
              else resolve();
            };
            requestAnimationFrame(frame);
          });
          delete cities.save;
          return {
            saves: cities.saves - saves,
            longest,
            mean: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
            most: Math.max(...gaps),
            late: (gaps.filter((gap) => gap > 17).length * 100) / gaps.length,
            work: meter.work.mean,
            workMost: meter.work.most,
          };
        });
        await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        console.log(`     CPU 1/${rate}, ${saving ? 'with' : 'without'} saves: ${Object.entries(result).map(([key, value]) => `${key} ${Number(value.toFixed(2))}`).join(', ')}`);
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
