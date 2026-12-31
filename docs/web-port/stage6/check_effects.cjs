// Watches the dust, the launches, the disasters and the shake of an earthquake on the
// page of web/dist in headless Chrome, as an iPhone with touch. Refer to ../stage6-effects.md.
//
// node check_effects.cjs <web/dist> <folder> <x> <y> [measure]
// The folder has the cities town, launch and sea of `effects_city`, and its shake.txt
// for 16 pixels. It gets the screenshots. x and y are the tile of the arcology that leaves first.
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, folder, launchX, launchY, mode] = process.argv.slice(2);
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const QUERY_SHEET = '#sheet.open';

/** Helpers in the page. */
function helpers() {
  const { engine, camera, map, cities } = window.oldcity2k;
  const { edge } = engine.status();
  const middle = ({ x, y }) => [0, 1].map((axis) => engine.tileCorners(x, y).reduce((sum, corner) => sum + corner[axis] / 4, 0));
  /** Read a copy: the browser would change how it keeps a canvas that is read often. */
  const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const pixels = () => {
    const canvas = document.querySelector('#map');
    [copy.canvas.width, copy.canvas.height] = [canvas.width, canvas.height];
    copy.drawImage(canvas, 0, 0);
    return new Int32Array(copy.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
  };
  // the number of regions that the effects changed, in each frame
  const played = [];
  const { effects } = engine;
  engine.effects = (...values) => {
    const regions = effects.apply(engine, values);
    played.push(regions.length);
    return regions;
  };
  // the time of the marks that the map took last
  let phase = 0;
  const { sync } = map;
  map.sync = (now) => {
    phase = now;
    sync.call(map, now);
  };
  window.check = {
    phase: () => phase,
    played,
    pixels,
    middle,
    show(tile, zoom) {
      camera.stop();
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
      camera.goTo(...middle(tile));
      return camera.toScreen(...middle(tile));
    },
    place: (tile) => camera.toScreen(...middle(tile)),
    picture: () => pixels().reduce((sum, pixel) => (sum * 31 + pixel) | 0, 7),
    /** How many pixels differ between what the page paints again by itself and a new paint of everything. */
    stale() {
      const shot = () => {
        map.refresh();
        map.draw();
        return pixels();
      };
      map.paint(Infinity, 1);
      // bring the rest of the screen to the same frame of the animations
      for (let turn = 0; turn < 2; turn++) map.animate(map.shown, Infinity);
      const kept = shot();
      map.forget();
      map.paint(Infinity, 1);
      const fresh = shot();
      return kept.reduce((sum, pixel, at) => sum + Number(pixel !== fresh[at]), 0);
    },
    async enter(name, city, state) {
      const bytes = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
      const files = { city: bytes(city), state: bytes(state) };
      const { population, funds, year, month, difficulty } = engine.summary(files.city);
      const record = { format: 1, id: name, name, savedAt: Date.now(), ...files, year, month, population, funds, difficulty, place: null, news: [] };
      await cities.store.put(record, false);
      if (!cities.open(record)) throw new Error('only the plain city opened');
      if (document.querySelector('#sheet.open')) document.querySelector('#sheet.open button').click();
    },
    /** Buildings of 2 tiles and more that the bulldozer takes, far from each other. */
    buildings(count) {
      const center = engine.cityCenter();
      const away = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      const found = [];
      const tiles = Array.from({ length: edge * edge }, (_, at) => ({ x: Math.floor(at / edge), y: at % edge })).sort((a, b) => away(a, center) - away(b, center));
      for (const tile of tiles) {
        if (found.length === count) break;
        if (engine.query(tile.x, tile.y).building < 140 || found.some((other) => away(tile, other) < 9)) continue;
        const seen = engine.tileAt(...middle(tile));
        if (seen?.x !== tile.x || seen.y !== tile.y) continue;
        if (engine.plan(0, tile, tile).state === 1) found.push(tile);
      }
      return found;
    },
    /** The tiles with a moving object of a kind. */
    things: (kind) =>
      Array.from({ length: edge * edge }, (_, at) => ({ x: Math.floor(at / edge), y: at % edge })).filter(({ x, y }) => engine.query(x, y).thing === kind),
    settled: () => map.complete && !camera.moving,
  };
}

const main = async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
    if (!ok) problems.push(text);
  };

  const openPage = async (size, density, { animation = true, ...options } = {}) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true, ...options });
    await context.addInitScript((animation) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify({ font: 'smooth', meter: false, animation })), animation);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`HTTP ${response.status()} ${response.url()}`));
    const ready = async () => {
      await page.waitForFunction(() => document.documentElement.dataset.state === 'ready', null, { timeout: 60000 });
      await page.evaluate(helpers);
      await wait(300);
    };
    await page.goto(base);
    await ready();
    const own = {
      page,
      ready,
      context,
      in: (name, ...values) => page.evaluate(([name, values]) => window.check[name](...values), [name, values]),
      /** The buttons of the speeds. The clock of the page does not know a speed that only the engine has. */
      go: async (speed) => {
        await own.press('速さを選ぶ', 200);
        await own.press(speed, 0);
      },
      pause: async () => {
        if ((await page.evaluate(() => window.oldcity2k.status.speed)) !== 1) await own.press('止める', 0);
        await page.waitForFunction(() => window.oldcity2k.status.speed === 1);
      },
      /** Begin a disaster in the middle of the screen, with the menu of the page. */
      begin: async (label) => {
        await own.press('情報');
        await page.locator('.menu-entry[data-page="disasters"]').tap();
        await wait(300);
        await own.press(label);
        await own.press('起こす', 0);
      },
      enter: async (name) => {
        const [city, state] = ['', '.state'].map((end) => fs.readFileSync(path.join(folder, `${name}.sc2${end}`)).toString('base64'));
        await own.in('enter', name, city, state);
        await own.pause();
        await wait(300);
      },
      press: async (label, after = 300) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(after);
      },
      show: async (tile, zoom) => {
        const at = await own.in('show', tile, zoom);
        await wait(100);
        await page.waitForFunction(() => window.check.settled());
        return at;
      },
      shot: (name) => page.screenshot({ path: path.join(folder, `effects-${name}.png`) }),
      /** Tap a building with the bulldozer, up to the button that begins. */
      bulldoze: async (tile, zoom) => {
        await own.press('土地');
        await page.locator('[data-tool="0"]').tap();
        await wait(350);
        const [x, y] = await own.show(tile, zoom);
        await page.touchscreen.tap(x, y);
        await wait(350);
      },
      /** For `time`, the picture of each frame and the regions that the effects changed. */
      watch: (time) =>
        page.evaluate(async (time) => {
          const { played, picture } = window.check;
          const [pictures, from, start] = [[], played.length, performance.now()];
          while (performance.now() - start < time) {
            await new Promise(requestAnimationFrame);
            const now = picture();
            if (now !== pictures.at(-1)) pictures.push(now);
          }
          return { pictures, played: played.slice(from) };
        }, time),
    };
    return own;
  };
  const SIZE = { width: 393, height: 736 };

  if (mode === 'measure') {
    await measure(await openPage(SIZE, 3));
    problems.forEach((problem) => console.error(problem));
    await browser.close();
    server.close();
    return;
  }

  // ---- the dust ----

  // with the setting of the moving pictures off, and while the time stands
  let own = await openPage(SIZE, 2, { animation: false });
  await own.enter('town');
  const [A, B, C, D, E] = await own.in('buildings', 5);
  for (const [tile, zoom] of [[A, 2], [B, 1], [C, 0.5]]) {
    await own.bulldoze(tile, zoom);
    const before = await own.in('picture');
    await own.press('確定', 0);
    const { pictures, played } = await own.watch(1500);
    const last = pictures.at(-1);
    // a slow frame of this check also slows the dust
    await wait(1500);
    const quiet = (await own.watch(500)).played.every((count) => count === 0);
    check(played.filter((count) => count > 0).length >= 2 && pictures.length >= 3 && last !== before, `zoom ${zoom}: the dust shows ${pictures.length} pictures, its regions change ${played.filter((count) => count > 0).length} times`);
    check(quiet, `zoom ${zoom}: it ends`);
    check((await own.in('stale')) === 0, `zoom ${zoom}: nothing of it stays`);
    await own.press('やめる');
  }

  // the picture in the middle of the dust, and the turn
  const wreck = async (tile, zoom) => {
    await own.bulldoze(tile, zoom);
    await own.press('確定', 250);
  };
  await wreck(D, 2);
  let stale = await own.in('stale');
  const during = await own.page.evaluate(() => window.check.played.slice(-60).some((count) => count > 0));
  check(stale === 0 && during, 'in the middle of it, the page has the pixels of a new paint');
  await own.press('左に回す', 0);
  await wait(150);
  const turned = await own.watch(1000);
  check(turned.played.every((count) => count === 0), 'a turn ends the dust');
  check((await own.in('stale')) === 0, 'nothing of it stays after the turn');
  await own.press('右に回す');
  await own.press('やめる');

  // a save in the middle of it
  await wreck(E, 2);
  const id = await own.page.evaluate(async () => {
    await window.oldcity2k.cities.save();
    return window.oldcity2k.cities.current.id;
  });
  const wanted = await own.page.evaluate(() => window.oldcity2k.status.funds);
  await own.page.reload();
  await own.ready();
  const open = await own.page.evaluate(() => window.oldcity2k.cities.current?.id);
  if (!open) await own.press('続きから');
  const back = await own.page.evaluate(() => ({ id: window.oldcity2k.cities.current.id, funds: window.oldcity2k.engine.status().funds, played: window.check.played.reduce((sum, count) => sum + count, 0) }));
  check(back.id === id && back.funds === wanted && back.played === 0 && (await own.in('stale')) === 0, `the city opens again without the dust: ${JSON.stringify(back)}`);
  await own.context.close();

  // ---- the pictures of the dust, the launch and what moves ----

  own = await openPage(SIZE, 2);
  await own.enter('town');
  await own.bulldoze(A, 2);
  await own.press('確定', 200);
  await own.shot('dust');
  await own.press('やめる');

  await own.enter('launch');
  const tower = { x: Number(launchX), y: Number(launchY) };
  await own.show(tower, 1);
  await own.page.evaluate(() => {
    const { camera } = window.oldcity2k;
    camera.goTo(camera.x, camera.y - 200);
    window.check.played.length = 0;
  });
  await own.go('ふつう');
  await own.page.waitForFunction(() => window.check.played.some((count) => count > 0));
  await wait(1700);
  await own.shot('launch');
  check((await own.in('stale')) === 0, 'the launch: the pixels of a new paint');
  await wait(3500);
  const { played } = await own.watch(1500);
  check(played.every((count) => count === 0) && (await own.in('stale')) === 0, 'the arcology is gone, and nothing of it stays');

  const SHOWN = { traffic: ['town', 10, 'a train'], ship: ['sea', 3, 'a ship'] };
  for (const [name, [city, kind, what]] of Object.entries(SHOWN)) {
    await own.enter(city);
    const [tile] = await own.in('things', kind);
    check(tile !== undefined, `there is ${what}`);
    await own.show(tile, 2);
    await wait(400);
    await own.shot(name);
    const looks = [];
    for (const zoom of [2, 1, 0.5]) {
      await own.show(tile, zoom);
      await wait(100);
      const [x, y] = await own.in('place', tile);
      // the same place with and without what moves
      looks.push(await own.page.evaluate(([x, y]) => {
        const { engine, map } = window.oldcity2k;
        const shot = (vehicles) => {
          engine.syncView(map.view, 64, 0, vehicles);
          map.forget();
          map.paint(Infinity, 1);
          map.refresh();
          map.draw();
          const { width } = document.querySelector('#map');
          return window.check.pixels().filter((_, at) => Math.abs((at % width) / 2 - x) < 24 && Math.abs(Math.floor(at / width) / 2 - y) < 24);
        };
        const [without, all] = [shot(false), shot(true)];
        return [map.view, all.some((pixel, at) => pixel !== without[at])];
      }, [x, y]));
    }
    // a ship in each size of the graphics, a train only in the large one
    check(looks.every(([view, shows]) => shows === (kind === 3 || view === 2)) && looks.some(([view]) => view < 2), `${what} shows at zoom 2, 1, 0.5: ${looks.map(([view, shows]) => `${shows} (size ${view})`).join(', ')}`);
  }

  // ---- the disasters ----

  // name, button, zoom, seconds until the picture, what moves
  const DISASTERS = [
    ['fire', '火災', 2, 0.2],
    ['flood', '洪水', 1, 4],
    ['riot', '暴動', 2, 3],
    ['tornado', '竜巻', 2, 0, 15],
    ['monster', '怪獣', 1, 0, 5],
    ['hurricane', 'ハリケーン', 1, 3],
    ['crash', '飛行機の墜落', 2, 0, 6],
  ];
  for (const [name, label, zoom, seconds, kind] of DISASTERS) {
    await own.enter('town');
    await own.show(await own.page.evaluate(() => window.oldcity2k.engine.cityCenter()), zoom);
    await own.go('速い');
    await own.begin(label);
    // the plane comes down after a while, and the explosion is short; a tornado can end soon too
    if (kind) await own.page.waitForFunction((kind) => window.check.things(kind).length > 0, kind, { polling: 100 });
    await wait(seconds * 1000);
    await own.pause();
    // the last changes come to the screen
    await wait(300);
    const { disaster, x, y } = await own.page.evaluate(() => window.oldcity2k.engine.emergency());
    const [tile] = kind ? await own.in('things', kind) : [{ x, y }];
    check(kind ? tile !== undefined : disaster !== 0, `${name}: ${kind ? `the object ${kind}` : 'the disaster'} is on the map`);
    if (tile && tile.x >= 0) await own.show(tile, zoom);
    // the monster is high above its tile
    if (kind === 5) await own.page.evaluate(() => window.oldcity2k.camera.goTo(window.oldcity2k.camera.x, window.oldcity2k.camera.y - 200));
    await wait(300);
    await own.shot(name);
    // the dust ends
    await wait(1500);
    const stale = await own.in('stale');
    const lacks = await own.page.evaluate(() => {
      const { engine, map } = window.oldcity2k;
      const wanted = window.check.pixels();
      engine.openView(map.view);
      map.sync(window.check.phase());
      map.forget();
      map.paint(Infinity, 1);
      map.refresh();
      map.draw();
      return window.check.pixels().reduce((sum, pixel, at) => sum + Number(pixel !== wanted[at]), 0);
    });
    check(stale === 0 && lacks === 0, `${name}: the pixels of a new paint, and ${lacks} pixels unlike a newly opened map`);
  }

  // ---- the earthquake ----

  for (const reducedMotion of ['no-preference', 'reduce']) {
    await own.context.close();
    own = await openPage(SIZE, 2, { reducedMotion });
    await own.enter('town');
    const target = { x: 40, y: 84 };
    await own.show(target, 1);
    const said = reducedMotion === 'reduce' ? 'with less movement: ' : 'earthquake: ';
    await own.page.evaluate(() => {
      const { map, camera } = window.oldcity2k;
      window.boxes = () => ['#bar', '#dock', '#zoom', '#map', '#overlay'].map((name) => Object.values(document.querySelector(name).getBoundingClientRect().toJSON()).join()).join('|');
      const { shake } = map;
      const log = (window.shakes = { offsets: [], camera: [camera.x, camera.y] });
      map.shake = (x, y) => {
        if (log.offsets.at(-1)?.join() !== `${x},${y}`) log.offsets.push([x, y]);
        shake.call(map, x, y);
      };
    });
    await own.go('ゆっくり');
    await own.begin('地震');
    if (reducedMotion === 'reduce') await wait(400);
    else await own.page.waitForFunction(() => window.shakes.offsets.some(([x]) => x !== 0));
    await wait(600);

    // the picture is the same one, moved by whole pixels
    const moved = await own.page.evaluate(() => {
      const { map } = window.oldcity2k;
      const offset = window.shakes.offsets.at(-1);
      const { width, height } = document.querySelector('#map');
      const shot = (x, y) => {
        map.shake(x, y);
        map.paint(Infinity, 1);
        map.refresh();
        map.draw();
        return window.check.pixels();
      };
      const other = shot(...offset);
      const boxes = window.boxes();
      const plain = shot(0, 0);
      const still = boxes === window.boxes();
      shot(...offset);
      let wrong = 0;
      for (let y = 40; y < height - 40; y++) for (let x = 40; x < width - 40; x++) wrong += Number(other[y * width + x] !== plain[(y - offset[1]) * width + x - offset[0]]);
      return { offset, wrong, still };
    });
    check(moved.wrong === 0, `${said}the map lies ${moved.offset} pixels away, ${moved.wrong} pixels differ`);
    if (reducedMotion !== 'reduce') await own.shot('earthquake');

    // a touch during it finds the tile
    const asked = await own.page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const { query } = engine;
      window.asked = null;
      engine.query = (x, y) => {
        window.asked ??= { x, y };
        return query.call(engine, x, y);
      };
      return window.oldcity2k.engine.tileAt(window.oldcity2k.camera.x, window.oldcity2k.camera.y);
    });
    await own.page.touchscreen.tap(...(await own.page.evaluate(() => window.oldcity2k.camera.toScreen(window.oldcity2k.camera.x, window.oldcity2k.camera.y))));
    await own.page.waitForSelector(QUERY_SHEET);
    const found = await own.page.evaluate(() => {
      delete window.oldcity2k.engine.query;
      return window.asked;
    });
    check(JSON.stringify(found) === JSON.stringify(asked), `${said}a touch asks about ${JSON.stringify(found)}, wanted ${JSON.stringify(asked)}`);
    await own.press('閉じる', 100);
    await own.press('土地', 150);
    await own.page.locator('[data-tool="0"]').tap();
    await wait(150);
    const at = await own.page.evaluate(() => window.oldcity2k.camera.toScreen(window.oldcity2k.camera.x, window.oldcity2k.camera.y));
    const site = await own.page.evaluate(() => window.oldcity2k.engine.tileAt(window.oldcity2k.camera.x, window.oldcity2k.camera.y));
    await own.page.touchscreen.tap(...at);
    await wait(150);
    const planned = await own.page.evaluate(() => ({ x: window.oldcity2k.builder.a?.x, y: window.oldcity2k.builder.a?.y }));
    const during = await own.page.evaluate(() => window.shakes.offsets.at(-1).join() !== '0,0');
    check(JSON.stringify(planned) === JSON.stringify(site) && during === (reducedMotion !== 'reduce'), `${said}the tool takes ${JSON.stringify(planned)}, wanted ${JSON.stringify(site)}${during ? ', the map still shakes' : ''}`);
    await wait(4000);
    const { offsets, camera } = await own.page.evaluate(() => window.shakes);
    const most = Math.max(...offsets.map(([x]) => Math.abs(x)));
    const away = await own.page.evaluate(([x, y]) => Math.hypot(window.oldcity2k.camera.x - x, window.oldcity2k.camera.y - y), camera);
    if (reducedMotion === 'reduce') check(most === 0, 'with less movement: the map never moves');
    else {
      check(most === 16 && offsets.length > 40, `earthquake: ${offsets.length} places, at most ${most} pixels of the screen away`);
      // the calls of this check move the map too, by the offset that it has
      const core = fs.readFileSync(path.join(folder, 'shake.txt'), 'utf8').trim().split('\n').map((line) => line.replace(' ', ','));
      let next = 0;
      const strange = offsets.slice(0, -1).map((offset) => offset.join()).filter((offset) => offset !== '0,0').filter((offset, at, all) => {
        if (offset === all[at - 1]) return false;
        const found = core.indexOf(offset, next);
        if (found < 0) return true;
        next = found + 1;
        return false;
      });
      check(strange.length === 0, `earthquake: the places are those of the core, in their order ${strange.join(' ')}`);
      check(offsets.at(-1).join() === '0,0', 'earthquake: the map comes back to its place');
    }
    check(moved.still, `${said}the bars, the buttons and the canvases stay`);
    check(away < 0.01, `${said}the camera is ${away.toFixed(3)} pixels from where it was`);
    await own.press('取消');
    await own.press('やめる');
    await own.pause();
    await wait(300);
    check((await own.in('stale')) === 0, `${said}the pixels of a new paint after it`);
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: the page, and nothing in the console');
  process.exitCode = problems.length ? 1 : 0;
};

/** The frames with a demolition every 1.2 seconds, and the same edits without their pictures. */
async function measure({ page, context, enter, show, go }) {
  const client = await context.newCDPSession(page);
  await enter('town');
  const middle = await page.evaluate(() => window.oldcity2k.engine.cityCenter());
  console.log('CPU | zoom | dust | frames | over 17 ms % | gap 99% ms | work ms | most ms');
  for (const rate of [1, 4]) {
    for (const zoom of [2, 1, 0.5]) {
      // each of them three times, in turn
      for (const on of [true, false, true, false, true, false]) {
        await enter('town');
        await show(middle, zoom);
        await go('ふつう');
        await wait(1500);
        await client.send('Emulation.setCPUThrottlingRate', { rate });
        await wait(500);
        const result = await page.evaluate(async ([on, middle]) => {
          const { engine, meter, map } = window.oldcity2k;
          const { effects } = map;
          // the engine keeps the effects that nobody shows
          if (!on) map.effects = () => undefined;
          meter.reset();
          const [gaps, end] = [[], performance.now() + 9000];
          let [last, next, place] = [0, 0, 0];
          while (performance.now() < end) {
            const now = await new Promise(requestAnimationFrame);
            if (last) gaps.push(now - last);
            last = now;
            if (now < next) continue;
            next = now + 1200;
            const [x, y] = [middle.x - 8 + (place % 4) * 4, middle.y - 8 + Math.floor(place / 4) * 4];
            place++;
            engine.build(0, { x, y }, { x: x + 3, y: y + 3 });
          }
          map.effects = effects;
          const sorted = gaps.sort((a, b) => a - b);
          return [sorted.length, (sorted.filter((gap) => gap > 17).length * 100) / sorted.length, sorted[Math.floor(sorted.length * 0.99)], meter.work.mean, meter.work.most];
        }, [on, middle]);
        await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        console.log([`1/${rate}`, zoom, on ? 'on' : 'off', ...result.map((value) => Number(value.toFixed(2)))].join(' | '));
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
