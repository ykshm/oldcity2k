// Turns the map, watches the moving pictures, and writes signs and names on the page of
// web/dist in headless Chrome, as an iPhone with touch. Refer to ../stage5b.md.
// With ONLY=375x667 it checks only this size, and then the disasters.
//
// node check_screen.cjs <web/dist> <output folder for the screenshots> <city of `build_city prepare`> <city with a fire>
// node check_screen.cjs <web/dist> <output folder> <city> <city> measure [seconds]
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, city, fireCity, mode, length = '10'] = process.argv.slice(2);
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
const [ROAD, COAL, POLICE, STADIUM] = [72, 38, 156, 171];
const dollars = (value) => `$${value.toLocaleString('en-US')}`;

/** Helpers in the page. */
function helpers() {
  const { engine, camera, builder, map } = window.oldcity2k;
  const edge = engine.status().edge;
  const middle = ({ x, y }) => [0, 1].map((axis) => engine.tileCorners(x, y).reduce((sum, corner) => sum + corner[axis] / 4, 0));
  const seen = (tile) => {
    const found = engine.tileAt(...middle(tile));
    return found?.x === tile.x && found.y === tile.y;
  };
  const tiles = () => {
    const center = engine.cityCenter();
    const away = ({ x, y }) => Math.hypot(x - center.x, y - center.y);
    return Array.from({ length: edge * edge }, (_, at) => ({ x: Math.floor(at / edge), y: at % edge })).sort((a, b) => away(a) - away(b));
  };
  const hash = (values) => values.reduce((sum, value) => (sum * 31 + value) | 0, 7);
  /** Read a copy: the browser would change how it keeps a canvas that is read often. */
  const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const read = (canvas, x = 0, y = 0, width = canvas.width, height = canvas.height) => {
    [copy.canvas.width, copy.canvas.height] = [width, height];
    copy.drawImage(canvas, -x, -y);
    return copy.getImageData(0, 0, width, height).data;
  };
  window.check = {
    read: (...values) => read(...values),
    middle,
    seen,
    tiles,
    /** Bring a tile to the middle of the free map, and give its place on the screen. */
    show(tile, zoom = 2, corner = false) {
      camera.stop();
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
      // the middle of a building of 2 or 4 tiles is the top corner of a tile
      const at = corner ? engine.tileCorners(tile.x, tile.y)[0] : middle(tile);
      camera.goTo(at[0], at[1] + 60 / zoom);
      return camera.toScreen(...at);
    },
    /** The nearest place for a tool of one place. The engine names a large building by its second tile. */
    place(number, skip = 0) {
      const { size } = engine.tools().find(({ tool }) => tool === number);
      const second = size > 2 ? 1 : 0;
      return tiles().find((tile) => {
        if (tile.x < 6 || tile.y < 6 || tile.x > edge - 12 || tile.y > edge - 12) return false;
        const plan = engine.plan(number, tile, tile);
        // half a building lies before the tile that the finger taps
        const aim = { x: tile.x - second + Math.floor(size / 2), y: tile.y - second + Math.floor(size / 2) };
        return plan.state === 1 && plan.question === 0 && plan.residents === 0 && seen(aim) && skip-- <= 0 && (window.check.aim = aim);
      }) && window.check.aim;
    },
    /** Two tiles for a road that turns once. */
    road() {
      const [dx, dy] = [7, 4];
      return tiles().map((a) => [a, { x: a.x + dx, y: a.y + dy }]).find(([a, b]) => {
        if (a.x < 6 || a.y < 6 || b.x > edge - 8 || b.y > edge - 8 || !seen(a) || !seen(b)) return false;
        const plan = engine.plan(72, a, b);
        return plan.state === 1 && plan.question === 0 && plan.placed === dx + dy + 1;
      });
    },
    free: (count, skip = 0) => tiles().filter((tile) => engine.query(tile.x, tile.y).building < 14 && seen(tile) && engine.signAt(tile.x, tile.y).reason === 0 && engine.signAt(tile.x, tile.y).label === 0).slice(skip, skip + count),
    /** The picture on the screen, as a number. */
    picture() {
      return hash(new Int32Array(read(document.querySelector('#map')).buffer));
    },
    /** How many pixels of the kept picture differ from a new paint of everything. */
    stale() {
      const canvas = document.querySelector('#map');
      const pixels = () => {
        map.refresh();
        map.draw();
        return new Int32Array(read(canvas).buffer);
      };
      const kept = pixels();
      map.forget();
      map.paint(Infinity, 1);
      const fresh = pixels();
      return kept.reduce((sum, pixel, at) => sum + Number(pixel !== fresh[at]), 0);
    },
    settled: () => map.complete && map.queue.length === 0 && !camera.moving,
    center: () => window.oldcity2k.engine.tileAt(camera.x, camera.y),
    ends: () => builder.plan && { a: builder.a, b: builder.b, cost: builder.plan.cost, tiles: builder.plan.tiles.map(({ x, y }) => `${x} ${y}`).sort() },
    turned: ({ x, y }, left) => (left ? { x: y, y: edge - 1 - x } : { x: edge - 1 - y, y: x }),
    funds: () => engine.status().funds,
    /** The keyboard of a phone: less of the page is in view, and nothing else changes. */
    keyboard(height, top = 0) {
      Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => height });
      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, get: () => top });
      visualViewport.dispatchEvent(new Event('resize'));
    },
    noKeyboard() {
      delete visualViewport.height;
      delete visualViewport.offsetTop;
      visualViewport.dispatchEvent(new Event('resize'));
    },
  };
}

/** Shown when a step fails. */
let lastPage = null;

const main = async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };

  const openPage = async (size, density, settings) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    await context.addInitScript((settings) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify(settings)), settings);
    const page = await context.newPage();
    lastPage = page;
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`${where} console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`${where} page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`${where} HTTP ${response.status()} ${response.url()}`));
    const ready = async () => {
      await page.waitForFunction(() => document.documentElement.dataset.state === 'ready', null, { timeout: 60000 });
      await page.evaluate(helpers);
      await wait(300);
    };
    await page.goto(base);
    await ready();
    const own = {
      page,
      client: await context.newCDPSession(page),
      in: (name, ...values) => page.evaluate(([name, values]) => window.check[name](...values), [name, values]),
      reload: async () => {
        await wait(400);
        await page.reload();
        await ready();
      },
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(300);
      },
      open: async (file) => {
        const before = await page.evaluate(() => window.oldcity2k.cities.current?.id);
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'ファイルから開く', exact: true }).first().tap()]);
        await chooser.setFiles(file);
        await page.waitForFunction((id) => window.oldcity2k.cities.current && window.oldcity2k.cities.current.id !== id, before);
        await wait(400);
      },
      pause: async () => {
        if ((await page.evaluate(() => window.oldcity2k.status.speed)) !== 1) await own.press('止める');
      },
      go: async (speed = 'ふつう') => {
        await own.press('速さを選ぶ');
        await own.press(speed);
      },
      pick: async (category, tool) => {
        await own.press(category);
        await page.locator(`[data-tool="${tool}"]`).tap();
        await wait(350);
      },
      tap: async ([x, y]) => {
        await page.touchscreen.tap(x, y);
        await wait(350);
      },
      dock: async () => (await page.locator('#dock').innerText()).replace(/\s+/g, ' '),
      sheet: async () => (await page.locator('#sheet.open').innerText().catch(() => '')).replace(/\s+/g, ' '),
      toast: async () => (await page.locator('#toast').textContent()) ?? '',
      settled: () => page.waitForFunction(() => window.check.settled(), null, { timeout: 15000 }),
      shot: async (name) => page.screenshot({ path: path.join(output, `screen-${name}.png`) }),
      /** No text is cut, and nothing of the page lies beside the screen. */
      fits: async (what) => {
        const cut = await page.evaluate(() => {
          const shown = (part) => part.getClientRects().length > 0 && getComputedStyle(part).visibility === 'visible';
          const parts = [...document.querySelectorAll('#bar *, #dock *, #sheet.open *, #alert *, #tools *, #zoom *, #layers *, #menu *, #turn *')].filter(shown);
          const wide = parts.filter((part) => part.tagName !== 'INPUT' && part.textContent && part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent.slice(0, 20));
          const beside = parts.filter((part) => {
            const { left, right, width } = part.getBoundingClientRect();
            return width > 0 && !part.closest('.chips') && (left < -1 || right > innerWidth + 1);
          });
          return [...wide, ...beside.map((part) => `beside: ${part.className || part.tagName}`)];
        });
        check(cut.length === 0, `${what}: every text fits ${cut.join(' | ')}`);
      },
      /** The buttons over the map are large enough, and cover nothing. */
      apart: async (what) => {
        const said = await page.evaluate(() => {
          const names = ['#bar', '#zoom', '#layers', '#menu', '#turn', '#alert', '#dock', '#tools'];
          const boxes = names.map((name) => [name, document.querySelector(name).getBoundingClientRect()]).filter(([, box]) => box.height > 0);
          const over = boxes.flatMap(([a, one], at) =>
            boxes.slice(at + 1).filter(([, other]) => one.left < other.right - 0.5 && other.left < one.right - 0.5 && one.top < other.bottom - 0.5 && other.top < one.bottom - 0.5).map(([b]) => `${a} over ${b}`),
          );
          const small = [...document.querySelectorAll('#turn button')].map((button) => button.getBoundingClientRect()).filter(({ width, height }) => Math.min(width, height) < 44);
          return [...over, ...small.map(({ width, height }) => `small ${width}x${height}`)];
        });
        check(said.length === 0, `${what}: the buttons lie apart ${said.join(', ')}`);
      },
    };
    return own;
  };

  const SIZES = [
    ['393x852', { width: 393, height: 852 }, 3, 'smooth'],
    ['375x667', { width: 375, height: 667 }, 2, 'pixel'],
  ];

  // ---- the time of the moving pictures ----

  if (mode === 'measure') {
    const own = await openPage({ width: 393, height: 736 }, 3, { font: 'smooth', meter: false, animation: true });
    const { page, client } = own;
    await own.press('見本の都市で始める');
    await page.waitForFunction(() => window.oldcity2k.animation.facts.ready);
    const home = await page.evaluate(() => ({ x: window.oldcity2k.camera.x, y: window.oldcity2k.camera.y }));
    const finger = async (type, x, y) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const drag = async (from, to) => {
      await finger('touchStart', ...from);
      for (let step = 1; step <= 50; step++) await finger('touchMove', ...from.map((value, axis) => value + ((to[axis] - value) * step) / 50));
      await finger('touchEnd');
    };
    console.log('CPU | map | speed | zoom | pictures | frames | late % | gap 99% ms | work ms | most ms | areas | area ms');
    for (const rate of [1, 4]) {
      for (const [moves, speed, zoom] of [[false, '速い', 2], [false, '速い', 1], [false, '速い', 0.5], [false, '最速', 0.5], [true, '速い', 2], [true, '速い', 1], [true, '速い', 0.5], [true, '最速', 0.5]]) {
        // each of them twice, in turn
        for (const on of [true, false, true, false]) {
          await page.evaluate(([on, zoom, { x, y }]) => {
            const { animation, camera } = window.oldcity2k;
            animation.turn(on);
            camera.stop();
            camera.zoomAt(zoom, camera.middleX, camera.middleY);
            camera.goTo(x, y);
          }, [on, zoom, home]);
          await own.go(speed);
          await wait(700);
          await client.send('Emulation.setCPUThrottlingRate', { rate });
          await wait(700);
          await page.evaluate(() => {
            window.oldcity2k.meter.reset();
            window.gaps = [];
            let last = 0;
            const frame = (now) => {
              if (last) window.gaps.push(now - last);
              last = now;
              window.frameId = requestAnimationFrame(frame);
            };
            window.frameId = requestAnimationFrame(frame);
          });
          const until = Date.now() + Number(length) * 1000;
          for (let turn = 0; Date.now() < until; turn++) {
            if (moves) await drag(...(turn % 4 < 2 ? [[350, 560], [50, 410]] : [[50, 410], [350, 560]]));
            else await wait(200);
          }
          const result = await page.evaluate(() => {
            cancelAnimationFrame(window.frameId);
            const { work, animation } = window.oldcity2k.meter;
            const sorted = [...window.gaps].sort((a, b) => a - b);
            return [sorted.length, (sorted.filter((gap) => gap > 17).length * 100) / sorted.length, sorted[Math.floor(sorted.length * 0.99)], work.mean, work.most, animation.count, animation.mean];
          });
          await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
          console.log([`1/${rate}`, moves ? 'moves' : 'still', speed, zoom, on ? 'on' : 'off', ...result.map((value) => Number(value.toFixed(2)))].join(' | '));
        }
      }
    }
    await browser.close();
    server.close();
    problems.forEach((problem) => console.error(problem));
    return;
  }

  for (const [name, size, density, font] of SIZES) {
    if (!(process.env.ONLY ?? name).includes(name)) continue;
    where = name;
    requests.length = 0;
    const own = await openPage(size, density, { font, meter: false });
    const { page } = own;
    await own.open(city);
    await own.pause();
    await page.waitForFunction(() => window.oldcity2k.animation.facts.ready);
    check(requests.filter((url) => url === '/animation.bin').length === 1, 'the moving pictures come once');

    // ---- the turn ----

    await own.settled();
    await own.apart('the map');
    await own.fits('the map');
    for (const zoom of [2, 1, 0.5]) {
      await page.evaluate((zoom) => {
        const { camera } = window.oldcity2k;
        camera.zoomAt(zoom, camera.middleX, camera.middleY);
      }, zoom);
      await own.settled();
      await wait(80);
      for (const [label, left] of [['左に回す', true], ['右に回す', false]]) {
        const [start, first] = [await own.in('picture'), await own.in('center')];
        let tile = first;
        let [kept, stale, same] = [true, 0, 0];
        for (let turn = 0; turn < 4; turn++) {
          await own.press(label);
          await own.settled();
          await wait(60);
          tile = await own.in('turned', tile, left);
          const middle = await page.evaluate((tile) => {
            const { camera } = window.oldcity2k;
            const [x, y] = window.check.middle(tile);
            return Math.hypot(camera.x - x, camera.y - y);
          }, tile);
          kept &&= middle < 24;
          stale += await own.in('stale');
          same += Number((await own.in('picture')) === start);
        }
        check(kept && tile.x === first.x && tile.y === first.y, `${label}, zoom ${zoom}: the tile in the middle stays there`);
        check(stale === 0, `${label}, zoom ${zoom}: ${stale} pixels of an old direction`);
        check(same === 1 && (await own.in('picture')) === start, `${label}, zoom ${zoom}: after four turns the picture is the first one, and not before`);
      }
    }

    // how fast the new direction shows
    const frames = await page.evaluate(async () => {
      const { map } = window.oldcity2k;
      const counts = [];
      for (let turn = 0; turn < 8; turn++) {
        document.querySelector('#turn button').click();
        let count = 0;
        do {
          await new Promise(requestAnimationFrame);
          count++;
        } while (!map.complete);
        counts.push(count);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      return counts;
    });
    console.log(`     frames until the new direction covers the screen, zoom 0.5: ${frames.join(' ')}`);
    await own.press('左に回す');
    await own.shot(`${name}-turned`);
    await own.press('右に回す');

    // a plan stays on its land, and costs what the strip tells
    const road = await own.in('road');
    await own.pick('交通', ROAD);
    await own.tap(await own.in('show', road[0], 1));
    await own.tap(await page.evaluate((tile) => window.oldcity2k.camera.toScreen(...window.check.middle(tile)), road[1]));
    const before = await own.in('ends');
    check(before?.tiles.length === 12, `a road plan of ${before?.tiles.length} tiles`);
    await own.press('左に回す');
    const after = await own.in('ends');
    const moved = await page.evaluate(({ a, b }) => [a, b].map((tile) => window.check.turned(tile, true)), before);
    check(JSON.stringify([after.a, after.b]) === JSON.stringify(moved) && after.cost === before.cost && after.tiles.length === before.tiles.length, `the plan turns with the map: ${JSON.stringify([after.a, after.b])}, ${dollars(after.cost)}`);
    const knobs = await page.evaluate(() => window.oldcity2k.builder.handles.layout().length);
    check(knobs === 2, `${knobs} handles`);
    await own.apart('a plan');
    if (name === '393x852') await own.shot(`${name}-plan`);
    let funds = await own.in('funds');
    check((await own.dock()).includes(dollars(after.cost)), `the strip: ${await own.dock()}`);
    await own.press('確定');
    check(funds - (await own.in('funds')) === after.cost, `the road costs ${dollars(funds - (await own.in('funds')))}`);
    await own.press('右に回す');
    const built = await page.evaluate((tiles) => tiles.every((tile) => {
      const [x, y] = tile.split(' ').map(Number);
      return window.oldcity2k.engine.query(x, y).building >= 29;
    }), before.tiles);
    check(built, 'after the turn back the road is where the plan was');

    // a large building: its first tile is another corner after a turn
    const plant = await own.in('place', COAL);
    await own.pick('電気水道', COAL);
    await own.tap(await own.in('show', plant, 1, true));
    const site = await own.in('ends');
    for (let turn = 1; turn <= 3; turn++) {
      await own.press('左に回す');
      const now = await own.in('ends');
      const same = await page.evaluate(([tiles, turn]) => tiles.map((tile) => {
        let [x, y] = tile.split(' ').map(Number);
        for (let at = 0; at < turn; at++) ({ x, y } = window.check.turned({ x, y }, true));
        return `${x} ${y}`;
      }).sort().join(), [site.tiles, turn]);
      check(site.tiles.length === 16 && now.tiles.join() === same && now.cost === site.cost, `the power plant turns, ${turn}`);
    }
    funds = await own.in('funds');
    await own.press('確定');
    check(funds - (await own.in('funds')) === site.cost, `the power plant costs ${dollars(site.cost)}`);
    await own.press('左に回す');
    await own.press('やめる');

    // the query, and the news
    const asked = (await own.in('free', 1))[0];
    await own.tap(await own.in('show', asked));
    const said = await own.sheet();
    await own.press('左に回す');
    const frame = await page.evaluate((tile) => {
      const [x, y] = window.oldcity2k.camera.toScreen(...window.check.middle(window.check.turned(tile, true)));
      const canvas = document.querySelector('#overlay');
      const density = canvas.width / innerWidth;
      const pixels = window.check.read(canvas, Math.round((x - 34) * density), Math.round(y * density), 6 * density, 1);
      return pixels.some((value, at) => at % 4 === 3 && value > 0);
    }, asked);
    check((await own.sheet()) === said && frame, 'the query and its frame stay at their tile');
    await own.press('閉じる');
    const news = await page.evaluate(() => {
      const { news, engine } = window.oldcity2k;
      news.entries.push({ year: 2055, month: 1, text: '試験', x: 30, y: 40 });
      document.querySelector('#turn button').click();
      return { entry: news.entries.at(-1), wanted: window.check.turned({ x: 30, y: 40 }, true), rotation: engine.status().rotation };
    });
    check(news.entry.x === news.wanted.x && news.entry.y === news.wanted.y, 'the place of a message turns');
    await own.press('情報');
    await page.locator('.menu-entry[data-page="news"]').tap();
    await wait(300);
    await own.press('場所を見る');
    await wait(300);
    const looked = await own.in('center');
    check(looked && Math.hypot(looked.x - news.wanted.x, looked.y - news.wanted.y) <= 2, `場所を見る goes to ${JSON.stringify(looked)}`);

    // the maps, and the neighbors
    await own.press('情報');
    await page.locator('.menu-entry[data-page="maps"]').tap();
    await wait(500);
    const small = () => page.evaluate(() => {
      const canvas = document.querySelector('.whole-map canvas');
      return [canvas.toDataURL().length + canvas.toDataURL().slice(-400), document.querySelector('.seen').style.transform];
    });
    const [map, seen] = await small();
    await own.press('右に回す');
    const [mapAfter, seenAfter] = await small();
    check(map !== mapAfter && seen !== seenAfter, 'the small map and its frame turn');
    if (name === '375x667') await own.shot(`${name}-maps`);
    await own.press('閉じる');
    const sides = async () => {
      await own.press('情報');
      await page.locator('.menu-entry[data-page="neighbors"]').tap();
      await wait(300);
      const rows = await page.evaluate(() => [...document.querySelectorAll('.neighbor')].map((row) => [row.dataset.side, row.querySelector('.amount').textContent]).sort());
      await own.press('閉じる');
      return rows.map(([, amount]) => amount);
    };
    const [one, , ] = [await sides(), await own.press('左に回す')];
    const other = await sides();
    check([0, 1, 2, 3].some((by) => by !== 0 && one.every((amount, at) => amount === other[(at + by) % 4])) || new Set(one).size === 1, `the neighbors turn: ${one} | ${other}`);

    // ---- the moving pictures ----

    const shown = () => page.evaluate(() => window.oldcity2k.map.shown);
    await page.evaluate(() => {
      const { camera } = window.oldcity2k;
      camera.zoomAt(2, camera.middleX, camera.middleY);
    });
    const water = await page.evaluate(() => {
      const { engine, map } = window.oldcity2k;
      map.chooseView(0);
      return window.check.tiles().find((tile) => engine.query(tile.x, tile.y).ground > 1 && engine.query(tile.x, tile.y).building === 0 && tile.x > 20 && tile.y > 20 && tile.x < 108 && tile.y < 108);
    });
    await own.in('show', water);
    await own.settled();
    await wait(300);
    const stands = await own.in('picture');
    await wait(600);
    check((await own.in('picture')) === stands, 'the pictures stand while the time stands, as in the desktop version');
    const watch = (time) => page.evaluate(async (time) => {
      const { map } = window.oldcity2k;
      const [frames, pictures] = [new Set(), new Set()];
      for (const end = performance.now() + time; performance.now() < end; ) {
        await new Promise(requestAnimationFrame);
        if (map.queue.length) continue;
        frames.add(map.shown);
        pictures.add(window.check.picture());
      }
      return { frames: frames.size, pictures: pictures.size };
    }, time);
    await own.go('ゆっくり');
    const runs = await watch(1600);
    check(runs.frames === 8 && runs.pictures >= 6, `while the time runs: ${runs.frames} frames, ${runs.pictures} pictures`);
    // a finger holds the map
    const [holdX, holdY] = [size.width / 2, size.height / 2];
    await own.client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: holdX, y: holdY, id: 1 }] });
    await own.client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: holdX + 30, y: holdY, id: 1 }] });
    await wait(100);
    const held = [await shown(), await wait(700), await shown()];
    await own.client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(1200);
    check(held[0] === held[2] && (await watch(400)).frames >= 2, 'they stand while a finger holds the map, and go on after');
    await own.pause();
    await own.settled();
    check((await own.in('stale')) === 0, 'after the stop the whole screen shows one frame');
    // the switch
    await own.press('メニュー');
    await own.fits('the menu');
    check((await own.sheet()).includes('日本語の看板と名前は入りません'), 'the menu tells what the file does not keep');
    if (name === '375x667') await own.shot(`${name}-menu`);
    await own.press('設定');
    await own.fits('the settings');
    if (name === '393x852') await own.shot(`${name}-settings`);
    await page.getByRole('switch', { name: '動く絵' }).tap();
    await own.press('閉じる');
    await own.go('ゆっくり');
    const off = await watch(1200);
    check(off.frames === 1 && (await shown()) === 0, 'without them frame 0 stays');
    await own.pause();
    requests.length = 0;
    await own.reload();
    await wait(800);
    check(!requests.includes('/animation.bin') && !(await page.evaluate(() => window.oldcity2k.animation.facts.ready)), 'and the next visit does not fetch them');
    await own.press('メニュー');
    await own.press('設定');
    await page.getByRole('switch', { name: '動く絵' }).tap();
    await page.waitForFunction(() => window.oldcity2k.animation.facts.ready);
    await own.press('閉じる');

    // ---- the signs ----

    const list = () => page.evaluate(() => window.oldcity2k.engine.signs().map(({ x, y, text }) => ({ x, y, text })));
    const own50 = await list();
    const [first, second] = await own.in('free', 2, 3);
    await own.pick('施設', -10);
    check((await own.dock()).includes('看板') && (await own.dock()).includes('置く所を押す'), `the tool: ${await own.dock()}`);
    await own.tap(await own.in('show', second));
    // the handle moves the place
    const knob = await page.evaluate(() => window.oldcity2k.builder.handles.layout()[0]);
    const [toX, toY] = await page.evaluate(([from, to]) => {
      const { camera } = window.oldcity2k;
      const [a, b] = [from, to].map((tile) => camera.toScreen(...window.check.middle(tile)));
      return [b[0] - a[0], b[1] - a[1]];
    }, [second, first]);
    await own.client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: knob.x, y: knob.y, id: 1 }] });
    for (let step = 1; step <= 8; step++) {
      await own.client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: knob.x + (toX * step) / 8, y: knob.y + (toY * step) / 8, id: 1 }] });
      await wait(30);
    }
    await own.client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(300);
    const aimed = (await own.in('ends')).a;
    check(aimed.x !== second.x || aimed.y !== second.y, `the handle moves the sign to ${aimed.x} ${aimed.y}`);
    await own.fits('the strip of a sign');
    await own.press('文字を入れる');
    await own.settled();
    const field = page.locator('.name-input');
    check(await page.getByRole('button', { name: '決める', exact: true }).isDisabled(), 'an empty sign cannot stand');
    const look = await field.evaluate((input) => ({ size: parseFloat(getComputedStyle(input).fontSize), focus: document.activeElement === input }));
    check(look.size >= 16 && look.focus, `the letters of the field have ${look.size}px`);
    await field.fill(' 中央駅まえの大きな木のある広場へようこそ、旅の人たち');
    check((await field.inputValue()).length === 23 && (await own.sheet()).includes('あと0文字'), `23 letters stay: ${await field.inputValue()}`);
    await field.fill('中央駅まえの広場');
    check((await own.sheet()).includes('あと15文字'), 'the letters that are left');
    await own.fits('the sheet of a sign');
    await own.shot(`${name}-sign-text`);

    // the keyboard takes the lower half
    const seenIn = async (what, height) => {
      const hidden = await page.evaluate(([height, labels]) => {
        const parts = [document.querySelector('.name-input'), ...[...document.querySelectorAll('#sheet-foot button')].filter(({ textContent }) => labels.includes(textContent))];
        return parts.filter((part) => {
          const { top, bottom, left } = part.getBoundingClientRect();
          return top < visualViewport.offsetTop || bottom > visualViewport.offsetTop + height || !part.contains(document.elementFromPoint(left + 20, (top + bottom) / 2));
        }).map((part) => `${part.className} ${part.getBoundingClientRect().bottom}`);
      }, [height, ['決める', 'やめる', 'あとで決める']]);
      check(hidden.length === 0, `${what}: with ${height}px above the keyboard the field and the buttons are in view ${hidden.join(', ')}`);
    };
    const above = size.height === 667 ? 330 : 440;
    for (const top of [0, 90]) {
      await own.in('keyboard', above, top);
      await wait(100);
      await seenIn(`a sign, page moved by ${top}`, above);
    }
    await own.in('noKeyboard');
    // a finger on the map keeps the text
    await own.tap([60, size.height - 200]);
    check((await field.inputValue()) === '中央駅まえの広場', 'a finger on the map leaves the sheet open');
    await own.press('決める');
    let now = await list();
    check(now.length === own50.length + 1 && now.some(({ x, y, text }) => x === aimed.x && y === aimed.y && text === '中央駅まえの広場'), `the sign stands: ${await own.toast()}`);
    /** The plate is drawn over the tile: dark letters on white. */
    const plate = (tile) => page.evaluate(async (tile) => {
      const { signs, camera, map } = window.oldcity2k;
      await new Promise(requestAnimationFrame);
      const sign = signs.list.find(({ x, y }) => x === tile.x && y === tile.y);
      if (!sign) return 'no sign';
      const [x, y] = camera.toScreen(sign.left, sign.top);
      const [midX, midY] = camera.toScreen(...window.check.middle(tile));
      if (Math.hypot(x - midX, y - midY) > 1) return `at ${x} ${y}, not ${midX} ${midY}`;
      const data = window.check.read(document.querySelector('#map'), ...[x - 20, y - 30, 40, 16].map((value) => Math.round(value * camera.density)));
      let [white, dark] = [0, 0];
      for (let at = 0; at < data.length; at += 4) {
        if (data[at] > 240 && data[at + 1] > 240 && data[at + 2] > 240) white++;
        if (data[at] < 60 && data[at + 1] < 80 && data[at + 2] < 90) dark++;
      }
      return white > data.length / 12 && dark > 50 && map.over ? 'here' : `white ${white}, dark ${dark}`;
    }, tile);
    await wait(100);
    check((await plate(aimed)) === 'here', `its plate: ${await plate(aimed)}`);
    await own.press('やめる');
    await own.shot(`${name}-signs`);
    // turned, underground, and far away
    let turnedTile = aimed;
    for (let turn = 0; turn < 4; turn++) {
      await own.press('左に回す');
      await own.settled();
      turnedTile = await own.in('turned', turnedTile, true);
      await own.in('show', turnedTile);
      await wait(120);
      const found = await plate(turnedTile);
      check(found === 'here', `after ${turn + 1} turns the plate is over its tile: ${found}`);
    }
    await page.locator('#layers button').tap();
    await wait(400);
    const [below, belowOff] = [await own.in('picture'), await page.evaluate(() => {
      const { map } = window.oldcity2k;
      const kept = map.over;
      map.over = () => undefined;
      map.refresh();
      map.draw();
      const picture = window.check.picture();
      map.over = kept;
      return picture;
    })];
    check(below === belowOff, 'no plate underground');
    await page.locator('#layers button').tap();
    await wait(300);

    // another text, a refused place, and no sign
    await own.pick('施設', -10);
    await own.tap(await own.in('show', aimed));
    check((await own.dock()).includes('「中央駅まえの広場」') && (await own.dock()).includes('文字を直す'), `the strip of a sign that stands: ${await own.dock()}`);
    await own.fits('the strip of a sign that stands');
    if (name === '375x667') await own.shot(`${name}-sign-strip`);
    await own.press('文字を直す');
    check((await field.inputValue()) === '中央駅まえの広場', 'the field has the text');
    await field.fill('<b>&中央');
    await field.press('Enter');
    await wait(400);
    now = await list();
    check(now.length === own50.length + 1 && now.some(({ text }) => text === '<b>&中央'), `Enter does as the button: ${await own.toast()}`);
    // it stays after another visit
    await own.press('やめる');
    await page.evaluate(() => window.oldcity2k.cities.save());
    await own.reload();
    check(JSON.stringify(await list()) === JSON.stringify(now), 'the signs stay after a new visit');
    await own.settled();
    await own.pick('施設', -10);
    await own.tap(await own.in('show', aimed));
    await own.press('文字を直す');
    await own.press('看板を消す');
    check((await list()).length === own50.length && (await own.toast()) === '看板を消しました', 'the sign goes');
    // 50 signs
    const more = await own.in('free', 60);
    const last = more.pop();
    const refusal = await page.evaluate((tiles) => tiles.reduce((reason, { x, y }, at) => reason || window.oldcity2k.engine.setSign(x, y, `S${at}`), 0), more);
    check(refusal === 20 && (await list()).length === 50, `50 signs, then reason ${refusal}`);
    await own.tap(await own.in('show', last));
    check((await own.dock()).includes('看板は50枚までです') && (await page.locator('#confirm').isDisabled()), `the strip: ${await own.dock()}`);
    await own.fits('the strip of a refused sign');
    const cost = await page.evaluate(async () => {
      const { signs, map, camera } = window.oldcity2k;
      camera.zoomAt(1, camera.middleX, camera.middleY);
      signs.read();
      map.refresh();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const run = (work) => {
        const start = performance.now();
        for (let at = 0; at < 200; at++) work();
        return (performance.now() - start) / 200;
      };
      const context = document.querySelector('#map').getContext('2d');
      return { read: run(() => signs.read()), draw: run(() => signs.draw(context)) };
    });
    console.log(`     50 signs: read ${cost.read.toFixed(3)} ms, draw ${cost.draw.toFixed(3)} ms`);
    if (name === '393x852') await own.shot(`${name}-fifty`);
    await page.evaluate((tiles) => tiles.forEach(({ x, y }) => window.oldcity2k.engine.setSign(x, y, '')), more);
    await own.press('取消');
    await own.press('やめる');

    // ---- the names ----

    const police = await own.in('place', POLICE);
    await own.pick('施設', POLICE);
    await own.tap(await own.in('show', police));
    await own.press('確定');
    // a facility has a text of its own
    await own.pick('施設', -10);
    await own.tap(await own.in('show', police));
    check((await own.dock()).includes('施設か隣の街への道があります'), `no sign on a facility: ${await own.dock()}`);
    await own.press('取消');
    await own.press('やめる');
    await own.tap(await own.in('show', police));
    const firstName = await page.evaluate(({ x, y }) => window.oldcity2k.engine.facilityName(x, y).text, police);
    check(firstName !== '' && (await own.sheet()).includes(`名前 ${firstName}`), `the first name: ${firstName}`);
    await own.fits('the query of a facility');
    await own.press('名前を変える');
    await own.fits('the sheet of a name');
    if (name === '375x667') await own.shot(`${name}-name`);
    await own.in('keyboard', above);
    await wait(100);
    await seenIn('a name', above);
    await own.in('noKeyboard');
    await field.fill('中央警察署');
    await own.press('決める');
    check((await own.sheet()).includes('名前 中央警察署'), 'the query shows the new name');
    if (name === '393x852') await own.shot(`${name}-query`);
    await own.press('左に回す');
    check((await own.sheet()).includes('名前 中央警察署'), 'also after a turn');
    await own.press('右に回す');
    await own.press('閉じる');
    await page.evaluate(() => window.oldcity2k.cities.save());
    await own.reload();
    await own.tap(await own.in('show', police));
    check((await own.sheet()).includes('名前 中央警察署'), 'and after a new visit');
    await own.press('名前を変える');
    await field.fill('');
    await own.press('決める');
    check((await own.sheet()).includes(`名前 ${firstName}`), 'an empty name brings the first one back');
    await own.press('閉じる');

    // ---- the stadium ----

    const build = async () => {
      const place = await own.in('place', STADIUM);
      await own.pick('施設', STADIUM);
      await own.tap(await own.in('show', place, 1, true));
      await own.press('確定');
      return place;
    };
    const stadium = await build();
    let text = await own.sheet();
    check(['競技とチーム名', 'アメフト', '野球', 'サッカー', 'クリケット', 'ラグビー', 'あとで決める'].every((part) => text.includes(part)), `the sheet of a stadium: ${text}`);
    await own.fits('the sheet of a stadium');
    await own.press('あとで決める');
    await own.press('やめる');
    await own.tap(await own.in('show', stadium));
    text = await own.sheet();
    check(text.includes('チームを決める') && !text.includes('競技 アメフト'), `the query of a stadium without a team: ${text}`);
    await own.fits('the query of a stadium');
    await own.press('チームを決める');
    await own.in('keyboard', above);
    await field.tap();
    await wait(200);
    await seenIn('a team', above);
    await own.in('noKeyboard');
    await page.getByRole('radio', { name: 'サッカー' }).tap();
    check(await page.getByRole('button', { name: '決める', exact: true }).isDisabled(), 'a team needs a name');
    await field.fill('みなとFC');
    await wait(100);
    if (name === '393x852') await own.shot(`${name}-team`);
    await own.press('決める');
    const team = await page.evaluate(({ x, y }) => window.oldcity2k.engine.stadium(x, y), stadium);
    check(!team.waits && team.teams[2].name === 'みなとFC', `the team: ${await own.toast()}`);
    await own.tap(await own.in('show', stadium));
    text = await own.sheet();
    check(text.includes('チーム みなとFC') && text.includes('競技 サッカー') && !text.includes('チームを決める'), `the query: ${text}`);
    await own.press('閉じる');
    const next = await build();
    const free = await page.evaluate(() => [...document.querySelectorAll('#sheet [role=radio]')].map(({ disabled }) => !disabled));
    check(free.join() === 'true,true,false,true,true', 'the game of the other stadium is taken');
    await own.fits('the sheet of the second stadium');
    if (name === '375x667') await own.shot(`${name}-team`);
    await page.getByRole('radio', { name: '野球' }).tap();
    await field.fill('Harbor');
    await own.press('決める');
    await page.evaluate(() => window.oldcity2k.cities.save());
    await own.reload();
    const both = await page.evaluate(([a, b]) => [a, b].map(({ x, y }) => window.oldcity2k.engine.stadium(x, y)), [stadium, next]);
    check(both.every(({ waits }) => !waits) && both[0].teams[2].name === 'みなとFC' && both[0].teams[1].name === 'Harbor', 'the teams stay after a new visit');
    await page.context().close();
  }

  // ---- the buttons beside a disaster, a tool and a plan, in each size and font ----

  for (const [name, size] of [['393x852', { width: 393, height: 852 }], ['375x667', { width: 375, height: 667 }], ['375x549', { width: 375, height: 549 }]]) {
    for (const font of ['smooth', 'pixel']) {
      where = `${name} ${font}`;
      const own = await openPage(size, 2, { font, meter: false });
      const { page } = own;
      await own.open(fireCity);
      await own.pause();
      await wait(400);
      check(await page.locator('#alert').isVisible(), 'a disaster runs');
      await own.apart('a disaster');
      await own.press('左に回す');
      const unit = await page.evaluate(() => ({ now: window.oldcity2k.engine.emergency() }));
      await own.press('場所を見る');
      const center = await own.in('center');
      check(Math.hypot(center.x - unit.now.x, center.y - unit.now.y) <= 3, `after a turn 場所を見る goes to the fire: ${JSON.stringify(center)}, ${unit.now.x} ${unit.now.y}`);
      // the place for a unit turns too
      await page.locator('.unit[data-unit="1"]').tap();
      await wait(300);
      await own.tap([size.width / 2 - 20, size.height * 0.4]);
      const spot = (await own.in('ends'))?.a;
      await own.press('右に回す');
      const turnedSpot = (await own.in('ends'))?.a;
      const wantedSpot = await own.in('turned', spot, false);
      check(turnedSpot?.x === wantedSpot.x && turnedSpot.y === wantedSpot.y, 'the place of a unit turns');
      await own.press('取消');
      await own.pick('電気水道', COAL);
      await own.tap([size.width / 2 - 20, size.height * 0.4]);
      await own.apart('a disaster, and a plan');
      await own.fits('a disaster, and a plan');
      if (name === '375x549' && font === 'smooth') await own.shot(`${name}-disaster`);
      if (name === '375x667' && font === 'smooth') await own.shot(`${name}-disaster`);
      await own.press('取消');
      await own.press('やめる');
      if (font === 'smooth') {
        await own.press('施設');
        await page.locator('#sheet-body').evaluate((body) => body.scrollTo(0, body.scrollHeight));
        await wait(200);
        await own.fits('the cards');
        if (name === '375x667') await own.shot(`${name}-cards`);
      }
      await page.context().close();
    }
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? `FAIL: ${problems.length} problems` : 'PASS: no console messages, no failed requests');
  process.exitCode = problems.length ? 1 : 0;
};
main().catch(async (error) => {
  await lastPage?.screenshot({ path: path.join(output, 'failure.png') }).catch(() => undefined);
  console.error('FAIL', error);
  process.exit(1);
});
