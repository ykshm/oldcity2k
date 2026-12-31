// Plays the sounds of web/dist in headless Chrome, as an iPhone with touch. Nobody
// hears them: the page counts the sounds that start. Refer to ../stage5.md.
//
// node check_page.cjs <web/dist> <output folder> <city with money> <city with a fire> [quick]
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' };
const [dist, output, richCity, fireCity, quick] = process.argv.slice(2);
/** How the server answers for the sounds: whole, missing, broken. */
let answers = 'whole';
const requests = [];
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  requests.push(url);
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  const sound = url.endsWith('.wav');
  if (!fs.existsSync(file) || (sound && answers === 'missing')) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  response.end(sound && answers === 'broken' ? '<!doctype html>' : fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const wavs = () => requests.filter((url) => url.endsWith('.wav')).length;

/** Tools with the numbers of their sounds, from native/core/sim/src/sim/tools/sounds.rs. */
const BUILDS = [
  [72, '道路', '500'],
  [84, '線路', '500'],
  [36, '電線', '514'],
  [48, '水道管', '500'],
  [108, '住宅の区画', '503'],
  [120, '商業の区画', '503'],
  [132, '工業の区画', '503'],
  [12, '木', '503'],
  [13, '水面', '511'],
  [38, '石炭発電所', '500'],
  [76, 'バス停', '521'],
  [86, '駅', '500 524'],
  [156, '警察署', '506'],
  [157, '消防署', '509'],
  [158, '病院', '506'],
  [159, '刑務所', '522'],
  [144, '学校', '523'],
  [168, '小さな公園', '513'],
  [170, '動物園', '527'],
  [2, '土地を上げる', '508'],
];

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  let messages = [];
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };
  const openContext = (size, density) => browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
  const openPage = async (context) => {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => messages.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => messages.push(`page error: ${error.message}`));
    const ready = () => page.waitForFunction(() => document.documentElement.dataset.state === 'ready', null, { timeout: 60000 });
    await page.goto(base);
    await ready();
    const own = {
      page,
      reload: async () => (await page.reload(), await ready()),
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(280);
      },
      sound: () => page.evaluate(() => ({ ...window.oldcity2k.sound.facts, played: { ...window.oldcity2k.sound.played } })),
      loaded: () => page.waitForFunction(() => window.oldcity2k.sound.facts.files === 30, null, { timeout: 20000 }),
      /** The numbers of the sounds that start while something runs. */
      heard: async (run) => {
        const before = (await own.sound()).played;
        await run();
        const { played } = await own.sound();
        return Object.keys(played).filter((id) => played[id] !== before[id]).join(' ');
      },
      open: async (file) => {
        const before = await page.evaluate(() => window.oldcity2k.cities.current?.id);
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'ファイルから開く', exact: true }).first().tap()]);
        await chooser.setFiles(file);
        await page.waitForFunction((id) => window.oldcity2k.cities.current && window.oldcity2k.cities.current.id !== id, before);
        await wait(300);
      },
      /** Pick a tool, tap a place where it can build, and leave the plan on the screen. */
      plan: async (tool) => {
        // the finger must hit the tile, so the ground is flat and nothing hides it
        const at = await page.evaluate((number) => {
          const { engine, builder, camera } = window.oldcity2k;
          const tool = engine.tools().find((known) => known.tool === number);
          const { edge } = engine.status();
          builder.pick(tool);
          for (let turn = 0; turn < edge * edge; turn++) {
            const [x, y] = [(Math.floor(turn / edge) * 5 + 40) % (edge - 8), (turn * 7 + 40) % (edge - 8)].map((value) => value + 4);
            const place = builder.point && tool.size > 2 ? { x: x + 1, y: y + 1 } : { x, y };
            const plan = engine.plan(number, place, place, {});
            if (plan.state !== 1 || plan.question) continue;
            // a building lies around the tile that the finger taps
            const corners = engine.tileCorners(place.x, place.y);
            const middle = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis] / 4, 0));
            const seen = engine.tileAt(...middle);
            if (seen?.x !== place.x || seen.y !== place.y) continue;
            camera.stop();
            camera.zoomAt(2, camera.middleX, camera.middleY);
            camera.goTo(middle[0], middle[1] + 40 / camera.zoom);
            return camera.toScreen(...middle);
          }
          return null;
        }, tool);
        if (!at) throw new Error(`no place for the tool ${tool}`);
        await page.touchscreen.tap(...at);
        await wait(120);
      },
      finish: async () => {
        await wait(700);
        await page.evaluate(() => window.oldcity2k.builder.pick(null));
      },
    };
    return own;
  };
  const quiet = (what) => {
    check(messages.length === 0, `${what}: no message in the console ${messages.join(' | ')}`);
    messages = [];
  };

  for (const [name, size, density] of [['375x549', { width: 375, height: 549 }, 2], ['393x736', { width: 393, height: 736 }, 3]]) {
    where = name;
    answers = 'whole';
    const context = await openContext(size, density);
    let own = await openPage(context);
    const { page } = own;

    // before and after the first touch
    await own.loaded();
    let now = await own.sound();
    check(now.state === 'none' && Object.keys(now.played).length === 0 && now.unpacked === 0, 'before a touch there is no AudioContext, and the 30 files are here');
    let heard = await own.heard(() => own.press('見本の都市で始める'));
    now = await own.sound();
    check(now.state === 'running' && heard === '505', `the first touch: AudioContext ${now.state}, sound ${heard}`);
    await own.press('止める');

    // buttons
    check((await own.heard(() => own.press('交通'))) === '505', 'a group of tools clicks');
    check((await own.heard(async () => (await page.locator('[data-tool="72"]').tap(), await wait(100)))) === '505', 'a tool clicks');
    check((await own.heard(() => own.press('やめる'))) === '', 'leaving a tool does not');
    check((await own.heard(() => own.press('拡大'))) === '505', 'the zoom clicks');
    check((await own.heard(async () => (await page.locator('#layers button').tap(), await wait(300), await page.locator('#layers button').tap(), await wait(300)))) === '505', 'the underground view clicks');
    // the info sheet, while the time stands. In the desktop version its windows are silent too
    const info = async (id) => {
      await page.locator('.tab').last().tap();
      await wait(280);
      if ((await page.locator('#sheet h2').textContent()) !== '情報') await own.press('戻る');
      await page.locator(`.menu-entry[data-page="${id}"]`).tap();
      await wait(350);
    };
    await info('disasters');
    check((await own.heard(() => own.press('洪水'))) === '', 'the choice of a disaster does not click');
    await own.press('閉じる');
    await info('industries');
    check((await own.heard(() => own.press('繊維の税を上げる'))) === '', 'nor the tax of one industry');
    await own.press('閉じる');
    await info('budget');
    check((await own.heard(() => own.press('住宅の税を上げる'))) === '512', 'a higher tax: 512');
    check((await own.heard(() => own.press('住宅の税を下げる'))) === '513', 'a lower tax: 513');
    check((await own.heard(() => own.press('警察を上げる'))) === '', 'the money of a service: nothing');
    await own.press('閉じる');
    check((await own.heard(() => own.press('メニュー'))) === '', 'the menu does not');

    // edits
    await own.reload();
    await own.press('メニュー');
    await own.open(richCity);
    await page.evaluate(() => window.oldcity2k.engine.setSpeed(1));
    await own.loaded();
    for (const [tool, title, expected] of BUILDS) {
      let spent = 0;
      // the residents refuse some buildings by chance, which sounds too
      for (let turn = 0; turn < 8; turn++) {
        await own.plan(tool);
        const before = await page.evaluate(() => window.oldcity2k.engine.status().funds);
        heard = await own.heard(() => own.press('確定'));
        spent = before - (await page.evaluate(() => window.oldcity2k.engine.status().funds));
        if (spent > 0 || heard !== '512') break;
        console.log(`     ${name} ${title}: the residents refused it, sound 512`);
        await own.finish();
      }
      check(heard === expected && spent > 0, `${title}: ${heard}, $${spent}`);
      await own.finish();
    }
    // the bulldozer on a building, and a refused edit
    await own.plan(0);
    heard = await own.heard(() => own.press('確定'));
    check(heard === '504 508', `撤去: ${heard}`);
    await own.finish();
    await own.plan(156);
    await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const { plan } = engine;
      engine.plan = (...request) => ({ ...plan.apply(engine, request), state: 2, sounds: [501] });
    });
    heard = await own.heard(() => own.press('確定'));
    check(heard === '501', `確定できなかった時: ${heard}`);
    await page.evaluate(() => delete window.oldcity2k.engine.plan);
    await own.finish();

    // a query of a building
    heard = await own.heard(async () => {
      const at = await page.evaluate(() => {
        const { engine, camera } = window.oldcity2k;
        const { edge } = engine.status();
        for (let tile = 0; tile < edge * edge; tile++) {
          const [x, y] = [tile % edge, Math.floor(tile / edge)];
          if (!engine.query(x, y).sounds.includes(506)) continue;
          const [top, , bottom] = engine.tileCorners(x, y);
          const seen = engine.tileAt(top[0], (top[1] + bottom[1]) / 2);
          if (seen?.x !== x || seen.y !== y) continue;
          camera.goTo(top[0], (top[1] + bottom[1]) / 2);
          return camera.toScreen(top[0], (top[1] + bottom[1]) / 2);
        }
        return null;
      });
      await page.touchscreen.tap(...at);
      await wait(200);
    });
    check(heard === '506', `警察署か病院の問い合わせ: ${heard}`);

    // many touches at once
    await page.evaluate(() => {
      for (let turn = 0; turn < 40; turn++) document.querySelector('#zoom button').click();
    });
    now = await own.sound();
    check(now.voices === 8, `40 clicks at once: ${now.voices} sounds`);
    await wait(1200);
    check((await own.sound()).voices === 0, 'they end');

    // a new city
    await own.press('メニュー');
    await own.press('新しい都市');
    await wait(400);
    check((await own.heard(() => own.press('地形を作り直す'))) === '529', '地形を作り直す: 529');
    heard = await own.heard(async () => (await own.press('この地形で始める'), await wait(700)));
    check(heard === '513', `この地形で始める: ${heard}`);

    // a fire
    await own.press('メニュー');
    await own.open(fireCity);
    await own.press('速さを選ぶ');
    await own.press('最速');
    const loop = (id, time) => page.waitForFunction((id) => window.oldcity2k.sound.facts.loop === id, id, { timeout: time }).then(() => true, () => false);
    check(await loop(520, 40000), '災害の始まり: the siren (520) loops');
    const siren = Date.now();
    check(await loop(507, 15000), `火災: the fire (507) loops, ${((Date.now() - siren) / 1000).toFixed(1)} s later`);
    await page.screenshot({ path: path.join(output, `${name}-fire.png`) });

    // the page goes away and comes back
    const show = (hidden) => page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await show(true);
    await wait(300);
    check((await own.sound()).state === 'suspended', 'a hidden page stops the sound');
    await show(false);
    await wait(300);
    check((await own.sound()).state === 'running' && (await own.sound()).loop === 507, 'it goes on when the page shows again');

    // the setting
    await own.press('メニュー');
    await own.press('設定');
    check((await page.getByRole('switch', { name: '効果音' }).getAttribute('aria-checked')) === 'true', 'the setting is on for a new player');
    await page.screenshot({ path: path.join(output, `${name}-settings.png`) });
    await page.getByRole('switch', { name: '効果音' }).tap();
    await wait(300);
    now = await own.sound();
    check(now.state === 'suspended' && now.loop === null && now.voices === 0, 'off: every sound ends');
    check((await own.heard(async () => (await own.press('拡大'), await own.press('交通'), await own.press('交通'), await wait(3000)))) === '', 'and no button and no fire is heard');
    requests.length = 0;
    await own.reload();
    await own.press('拡大');
    await own.press('交通');
    await own.press('交通');
    await wait(700);
    now = await own.sound();
    check(now.state === 'none' && now.files === 0 && wavs() === 0, 'after a reload the setting stays off, and the page fetches no sound');
    await own.press('メニュー');
    await own.press('設定');
    check((await page.getByRole('switch', { name: '効果音' }).getAttribute('aria-checked')) === 'false', 'the switch shows it');
    await page.getByRole('switch', { name: '効果音' }).tap();
    await own.loaded();
    check(wavs() === 30 && (await own.sound()).state === 'running', `on again: the page fetches ${wavs()} sounds`);
    check((await own.heard(() => own.press('閉じる'))) !== '', 'and a button clicks');
    check(await loop(507, 5000), 'the fire of the saved city is heard again');

    // the fire ends when another city opens
    await own.press('止める');
    await own.press('メニュー');
    await own.open(richCity);
    check((await own.sound()).loop === null, 'another city: no loop');
    await own.press('メニュー');
    await own.press('ライセンス');
    await page.screenshot({ path: path.join(output, `${name}-licenses.png`) });
    quiet('all of this');
    await context.close();

    // without the files
    for (const kind of ['missing', 'broken']) {
      answers = kind;
      requests.length = 0;
      const other = await openContext(size, density);
      own = await openPage(other);
      await wait(500);
      await own.press('見本の都市で始める');
      await own.press('止める');
      await own.plan(72);
      const before = await own.page.evaluate(() => window.oldcity2k.engine.status().funds);
      heard = await own.heard(() => own.press('確定'));
      const spent = before - (await own.page.evaluate(() => window.oldcity2k.engine.status().funds));
      await own.press('進める');
      const day = await own.page.evaluate(() => window.oldcity2k.status.ageInDays);
      await wait(4000);
      const later = await own.page.evaluate(() => window.oldcity2k.status.ageInDays);
      check(spent > 0 && heard === '' && later > day, `${kind} files: the road is there ($${spent}), and the time runs (${later - day} days)`);
      check(wavs() === 1, `it asked for ${wavs()} file`);
      // Chrome itself notes each request without an answer. A page cannot stop that.
      const noted = messages.filter((message) => message.includes('Failed to load resource'));
      messages = messages.filter((message) => !noted.includes(message));
      check(noted.length === (kind === 'missing' ? 1 : 0), `${noted.length} note of the browser about the request`);
      quiet(`${kind} files`);
      if (kind === 'missing') {
        answers = 'whole';
        await own.page.evaluate(() => window.dispatchEvent(new Event('online')));
        await own.loaded();
        check((await own.heard(() => own.press('拡大'))) === '505', 'when the network is back, the sounds come');
      }
      await other.close();
    }
  }

  // memory, time to unpack, and the frames
  where = 'numbers';
  answers = 'whole';
  const context = await openContext({ width: 393, height: 736 }, 3);
  const own = await openPage(context);
  const { page } = own;
  await own.loaded();
  await own.press('見本の都市で始める');
  const times = await page.evaluate(() => {
    const { sound } = window.oldcity2k;
    const times = [];
    for (let id = 500; id <= 529; id++) {
      const begin = performance.now();
      sound.unpack(id);
      times.push([id, performance.now() - begin]);
    }
    return times;
  });
  const slowest = times.reduce((most, entry) => (entry[1] > most[1] ? entry : most));
  const { bytes, unpacked } = await own.sound();
  check(unpacked === 30 && bytes < 6e6, `all ${unpacked} sounds unpacked: ${bytes} bytes, ${times.reduce((sum, [, time]) => sum + time, 0).toFixed(1)} ms, the slowest is ${slowest[0]} with ${slowest[1].toFixed(1)} ms`);

  if (!quick) {
    const client = await context.newCDPSession(page);
    await own.press('メニュー');
    await own.open(fireCity);
    await own.press('速さを選ぶ');
    await own.press('最速');
    for (const rate of [1, 4]) {
      for (const on of [false, true, false, true, false, true]) {
        await page.evaluate((on) => window.oldcity2k.sound.turn(on), on);
        await client.send('Emulation.setCPUThrottlingRate', { rate });
        await wait(1000);
        const result = await page.evaluate(async () => {
          const { camera, meter, sound } = window.oldcity2k;
          const count = () => Object.values(sound.played).reduce((sum, value) => sum + value, 0);
          const before = count();
          const gaps = [];
          meter.reset();
          await new Promise((resolve) => {
            const begin = performance.now();
            let [last, next] = [0, 0];
            const frame = (now) => {
              if (last) gaps.push(now - last);
              last = now;
              // the same way over the map each time
              const part = ((now - begin) % 8000) / 8000;
              camera.pan(Math.cos(part * 2 * Math.PI) * 6, Math.sin(part * 2 * Math.PI) * 6);
              // a sound of the player twice each second, beside those of the city
              if (now >= next) (next = now + 500), sound.play([[500, 503, 505, 514][Math.floor(now / 500) % 4]]);
              if (now - begin < 16000) requestAnimationFrame(frame);
              else resolve();
            };
            requestAnimationFrame(frame);
          });
          return { sounds: count() - before, loop: sound.facts.loop ?? 0, mean: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length, most: Math.max(...gaps), late: (gaps.filter((gap) => gap > 17).length * 100) / gaps.length, work: meter.work.mean, workMost: meter.work.most };
        });
        await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        console.log(`     CPU 1/${rate}, sound ${on ? 'on ' : 'off'}: ${Object.entries(result).map(([key, value]) => `${key} ${Number(value.toFixed(2))}`).join(', ')}`);
      }
    }
  }
  quiet('numbers');

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS');
  process.exitCode = problems.length ? 1 : 0;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
