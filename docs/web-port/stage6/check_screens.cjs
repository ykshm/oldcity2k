// The view switches, the signs of the neighbor cities and the terrain editor on the
// page of web/dist, in headless Chrome as an iPhone with touch. Refer to ../stage6.md.
//
// node check_screens.cjs <web/dist> <output folder for the screenshots> <city with funds> <city with a fire> [part 1|2|3]
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, city, fireCity, only] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

/** Helpers in the page. */
function helpers() {
  const { engine, camera, map } = window.oldcity2k;
  const middle = ({ x, y }) => [0, 1].map((axis) => engine.tileCorners(x, y).reduce((sum, corner) => sum + corner[axis] / 4, 0));
  /** Read a copy: the browser would change how it keeps a canvas that is read often. */
  const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const read = (canvas, x = 0, y = 0, width = canvas.width, height = canvas.height) => {
    [copy.canvas.width, copy.canvas.height] = [width, height];
    copy.drawImage(canvas, -x, -y);
    return new Int32Array(copy.getImageData(0, 0, width, height).data.buffer);
  };
  const hash = (values) => values.reduce((sum, value) => (sum * 31 + value) | 0, 7);
  window.check = {
    middle,
    picture: () => hash(read(document.querySelector('#map'))),
    /** How many pixels of the kept picture differ from a new paint of everything. */
    stale() {
      const pixels = () => {
        map.refresh();
        map.draw();
        return read(document.querySelector('#map'));
      };
      const kept = pixels();
      map.forget();
      map.paint(Infinity, 1);
      const fresh = pixels();
      return kept.reduce((sum, pixel, at) => sum + Number(pixel !== fresh[at]), 0);
    },
    settled: () => map.complete && map.queue.length === 0 && !camera.moving && !map.open,
    /** Bring a tile to the middle of the free map, and give its place on the screen. */
    show(tile, zoom = 2, higher = 0) {
      camera.stop();
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
      const [x, y] = middle(tile);
      camera.goTo(x, y + higher / zoom);
      return camera.toScreen(...middle(tile));
    },
    /** A number for the pixels around a place on the screen. */
    near(x, y, width, height) {
      const { density } = camera;
      return [...read(document.querySelector('#map'), Math.round(x * density), Math.round(y * density), Math.round(width * density), Math.round(height * density))];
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

  const openPage = async (size, density, font) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    await context.addInitScript((font) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify({ font, meter: false })), font);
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
    const client = await context.newCDPSession(page);
    const finger = (type, x, y) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const own = {
      page,
      context,
      in: (name, ...values) => page.evaluate(([name, values]) => window.check[name](...values), [name, values]),
      engine: (name, ...values) => page.evaluate(([name, values]) => window.oldcity2k.engine[name](...values), [name, values]),
      reload: async () => {
        await wait(400);
        await page.reload();
        await ready();
      },
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(300);
      },
      switch: async (label) => {
        await page.getByRole('switch', { name: label, exact: true }).tap();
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
      tap: async ([x, y]) => {
        await page.touchscreen.tap(x, y);
        await wait(300);
      },
      drag: async ([x, y], [toX, toY]) => {
        await finger('touchStart', x, y);
        for (let step = 1; step <= 12; step++) {
          await finger('touchMove', x + ((toX - x) * step) / 12, y + ((toY - y) * step) / 12);
          await wait(20);
        }
        await finger('touchEnd');
        await wait(250);
      },
      settled: async () => {
        await wait(80);
        await page.waitForFunction(() => window.check.settled(), null, { timeout: 15000 });
        await wait(60);
      },
      shot: async (name) => {
        await own.settled();
        await wait(200);
        await page.screenshot({ path: path.join(output, `screens-${name}.png`) });
      },
      text: async (selector) => (await page.locator(selector).innerText().catch(() => '')).replace(/\s+/g, ' '),
      /** No text is cut, nothing lies beside the screen, and no button is small. */
      fits: async (what) => {
        const bad = await page.evaluate(() => {
          const shown = (part) => part.getClientRects().length > 0 && getComputedStyle(part).visibility === 'visible' && !part.closest('[inert]');
          const parts = [...document.querySelectorAll('#game *')].filter(shown);
          const wide = parts.filter((part) => part.tagName !== 'INPUT' && part.textContent.trim() && part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1).map((part) => `cut: ${part.textContent.slice(0, 20)}`);
          const beside = parts.filter((part) => {
            const { left, right, width } = part.getBoundingClientRect();
            return width > 0 && !part.closest('.chips') && (left < -1 || right > innerWidth + 1);
          });
          const small = parts.filter((part) => part.matches('button, input') && Math.min(part.offsetWidth, part.offsetHeight) < 44).map((part) => `small: ${part.textContent || part.ariaLabel}`);
          return [...wide, ...beside.map((part) => `beside: ${part.className || part.tagName}`), ...small];
        });
        check(bad.length === 0, `${what}: every text and button fits ${bad.join(' | ')}`);
      },
      /** The parts over the map cover each other nowhere. */
      apart: async (what) => {
        const said = await page.evaluate(() => {
          const names = ['#bar', '#zoom', '#layers', '#views', '#view-board', '#menu', '#turn', '#land-undo', '#alert', '#dock', '#tools'];
          const boxes = names
            .map((name) => [name, document.querySelector(name)])
            .filter(([, part]) => part && getComputedStyle(part).visibility === 'visible')
            .map(([name, part]) => [name, part.getBoundingClientRect()])
            .filter(([, box]) => box.height > 0);
          return boxes.flatMap(([a, one], at) =>
            boxes.slice(at + 1).filter(([, other]) => one.left < other.right - 0.5 && other.left < one.right - 0.5 && one.top < other.bottom - 0.5 && other.top < one.bottom - 0.5).map(([b]) => `${a} over ${b}`),
          );
        });
        check(said.length === 0, `${what}: the parts lie apart ${said.join(', ')}`);
      },
    };
    return own;
  };

  const PAGES = [
    ['393x852', { width: 393, height: 852 }, 3, 'smooth'],
    ['375x667-dots', { width: 375, height: 667 }, 2, 'pixel'],
  ];
  const LOW = [
    ['375x549', { width: 375, height: 549 }, 2, 'smooth'],
    ['375x549-dots', { width: 375, height: 549 }, 2, 'pixel'],
  ];

  // ---- part 1: the view switches ----

  const checkViews = async () => {
    for (const [name, size, density, font] of PAGES) {
      where = name;
      const own = await openPage(size, density, font);
      const { page } = own;
      const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('oldcity2k')));
      await own.press('見本の都市で始める');
      await own.pause();
      await page.evaluate(() => window.check.show(window.oldcity2k.engine.cityCenter(), 0.5));
      await page.evaluate(() => window.oldcity2k.animation.turn(false));
      await own.settled();
      const plain = await own.in('picture');
      await own.press('表示');
      check(await page.locator('#view-board').isVisible(), 'the board opens');
      await own.apart('the board');
      await own.fits('the board');

      const seen = new Set([plain]);
      for (const [label, part] of [['建物を隠す', 1], ['区画を見る', 16], ['道路や電線を隠す', 2], ['水を隠す', 4], ['木を隠す', 8]]) {
        await own.switch(label);
        await own.settled();
        const picture = await own.in('picture');
        check(!seen.has(picture), `${label}: another picture`);
        seen.add(picture);
        check((await own.in('stale')) === 0, `${label}: as a new paint of everything`);
        await own.settled();
        check((await stored()).hidden === part && (await page.locator('#views .on').count()) === 1, `${label}: it is kept, and the button tells it`);
        await own.switch(label);
        await own.settled();
        check((await own.in('picture')) === plain && (await page.locator('#views .on').count()) === 0, `${label}: back to the first picture`);
      }

      await own.switch('木を隠す');
      await own.switch('道路や電線を隠す');
      if (name === '393x852') await own.shot(`${name}-views`);
      await own.settled();
      const less = await own.in('picture');
      // the board closes: by the button, by the map, and by another button
      await page.locator('#views button').tap();
      check(!(await page.locator('#view-board').isVisible()), 'the button closes the board');
      await page.locator('#views button').tap();
      await own.tap([60, size.height - 120]);
      check(!(await page.locator('#view-board').isVisible()) && !(await page.locator('#sheet.open').count()), 'a tap on the map closes the board, and asks nothing');
      await page.locator('#views button').tap();
      await own.press('拡大');
      check(!(await page.locator('#view-board').isVisible()), 'another button closes the board');
      await own.press('縮小');

      await own.reload();
      await own.settled();
      await page.evaluate(() => window.oldcity2k.animation.turn(false));
      check((await stored()).hidden === 10 && (await page.locator('#views .on').count()) === 1, 'the switches stay after a new start');
      await page.evaluate(() => window.check.show(window.oldcity2k.engine.cityCenter(), 0.5));
      await own.settled();
      check((await own.in('picture')) === less, 'the picture is the same after a new start');

      // underground
      await page.locator('#layers button').tap();
      await wait(300);
      await page.locator('#views button').tap();
      check((await page.locator('#view-board button:not(:disabled)').count()) === 0 && (await own.text('#view-board')).includes('地下の表示では'), 'underground: no switch works, and the board tells it');
      await own.fits('the board underground');
      if (name === '375x667-dots') await own.shot(`${name}-views-underground`);
      await page.locator('#layers button').tap();
      await own.settled();
      check((await own.in('picture')) === less, 'the ground hides the same after the underground view');

      // the moving pictures, and a hidden part
      await page.evaluate(() => window.oldcity2k.animation.turn(true));
      await page.waitForFunction(() => window.oldcity2k.animation.facts.ready);
      await own.press('進める');
      await page.locator('#views button').tap();
      const before = await page.evaluate(() => window.oldcity2k.animation.frame);
      await own.switch('水を隠す');
      await wait(900);
      await own.switch('水を隠す');
      await wait(500);
      await own.pause();
      await own.settled();
      check(await page.evaluate((before) => window.oldcity2k.animation.frame !== before, before), 'the pictures still move');
      check((await own.in('stale')) === 0, 'moving pictures and switches: as a new paint of everything');
      await own.context.close();
    }

    for (const [name, size, density, font] of LOW) {
      where = name;
      const own = await openPage(size, density, font);
      const { page } = own;
      await own.open(fireCity);
      check(await page.locator('#alert').isVisible(), 'a disaster runs');
      await own.apart('a disaster');
      const center = await page.evaluate(() => window.oldcity2k.engine.cityCenter());
      for (const tool of [156, 171, 0]) {
        await page.evaluate((tool) => {
          const { builder, engine } = window.oldcity2k;
          builder.pick(engine.tools().find((known) => known.tool === tool));
        }, tool);
        await own.tap(await own.in('show', center));
        check(await page.locator('#dock.planning').isVisible(), `a plan of ${tool} shows`);
        await own.apart(`a disaster, and a plan of ${tool}`);
        await page.locator('#views button').tap();
        await own.apart(`a disaster, a plan of ${tool}, and the board`);
        if (tool === 171 && font === 'smooth') await own.shot(`${name}-views-disaster`);
        await page.locator('#views button').tap();
      }
      await own.context.close();
    }
  };

  // ---- part 2: the names of the neighbor cities, and the signs at the connections ----

  /** The table of the upstream game. */
  const NAMES = [...fs.readFileSync(path.join(__dirname, '../../../game/src/model/city/neighbors.gd'), 'utf8').match(/const NAMES[^\]]*\] = \[([^\]]*)\]/)[1].matchAll(/"([^"]*)"/g)].map(([, name]) => name);

  const checkNeighbors = async () => {
    check(NAMES.length === 36, 'the upstream table has 36 names');
    for (const [name, size, density, font] of PAGES) {
      where = name;
      const own = await openPage(size, density, font);
      const { page } = own;
      const signs = () => page.evaluate(() => window.oldcity2k.signs.connections.map(({ x, y, left, top, text }) => ({ x, y, left, top, text })));
      await own.open(city);
      await own.pause();

      // the page
      const rows = async () => {
        await page.locator('.tab').last().tap();
        await wait(300);
        await page.locator('.menu-entry[data-page="neighbors"]').tap();
        await wait(400);
        return page.evaluate(() => [...document.querySelectorAll('.neighbor')].map((row) => [Number(row.dataset.side), row.querySelector('.neighbor-name span').textContent, row.querySelector('.amount').textContent]));
      };
      const shown = await rows();
      const { cities } = await own.engine('neighbors');
      const named = (side) => {
        const { name: number } = cities.find((known) => known.side === side);
        return number === 0 ? '' : (NAMES[number - 1] ?? `City ${number}`);
      };
      check(shown.length === 4 && shown.every(([side, text]) => text === named(side)), `the names of the neighbors: ${shown.map(([, text]) => text).join(', ')}`);
      await own.fits('the neighbors');
      if (name === '375x667-dots') await own.shot(`${name}-neighbors`);
      await own.press('閉じる');

      // roads to three edges
      const built = await page.evaluate(() => {
        const { engine } = window.oldcity2k;
        const { edge } = engine.status();
        const done = [];
        const sides = [
          (at) => [{ x: 3, y: at }, { x: 0, y: at }],
          (at) => [{ x: edge - 4, y: at }, { x: edge - 1, y: at }],
          (at) => [{ x: at, y: 3 }, { x: at, y: 0 }],
          (at) => [{ x: at, y: edge - 4 }, { x: at, y: edge - 1 }],
        ];
        sides.forEach((ends, side) => {
          let count = 0;
          for (let at = 6; at < edge - 6 && count < 2; at++) {
            const [from, to] = ends(at);
            const plan = engine.plan(72, from, to, { connection: 1 });
            if (plan.state !== 1 || plan.question !== 0) continue;
            if (engine.build(72, from, to, { connection: 1 }).state === 1) (count++, done.push([side, to]));
          }
        });
        return done;
      });
      await own.press('進める');
      await own.press('止める');
      await own.settled();
      const list = await signs();
      const wanted = await own.engine('connections');
      check(list.length >= 4 && list.length === wanted.length, `${built.length} roads to the neighbors, ${list.length} signs`);
      const place = ({ x, y }) => `${x} ${y}`;
      check(built.every(([, at]) => list.some((sign) => place(sign) === place(at))), 'a sign stands at the end of each road');
      const textsFit = async () => {
        const [near, texts] = [(await own.engine('neighbors')).cities, await signs()];
        const facts = await own.engine('connections');
        return facts.every((fact) => {
          const number = near.find(({ side }) => side === fact.side).name;
          return texts.find((sign) => place(sign) === place(fact)).text === `${number ? (NAMES[number - 1] ?? `City ${number}`) : '海'} ${fact.digit}`;
        });
      };
      check(await textsFit(), `their texts: ${list.map(({ text }) => text).join(', ')}`);

      // on the map: with the sign and without it
      const target = list.find((sign) => built.some(([, at]) => place(at) === place(sign)) && !sign.text.startsWith('海')) ?? list[0];
      /** Whether the picture above a tile changes with the switch. */
      const drawn = async (sign) => {
        const [x, y] = await own.in('show', sign, 2);
        await own.settled();
        const box = [x - 20, y - 32, 40, 24];
        const on = await own.in('near', ...box);
        await page.locator('#views button').tap();
        await own.switch('看板を出す');
        await own.settled();
        const without = await own.in('near', ...box);
        await own.switch('看板を出す');
        await own.settled();
        const again = await own.in('near', ...box);
        await page.locator('#views button').tap();
        return { hides: on.filter((pixel, at) => pixel !== without[at]).length > on.length / 2, returns: on.every((pixel, at) => pixel === again[at]) };
      };
      const first = await drawn(target);
      check(first.hides && first.returns, 'the switch takes the sign of a connection away and brings it back');
      await own.settled();
      if (name === '393x852') await own.shot(`${name}-connections`);

      // the turns
      let turned = target;
      const { edge } = await own.engine('status');
      for (let turn = 0; turn < 4; turn++) {
        await own.press('左に回す');
        await own.settled();
        turned = { ...turned, x: turned.y, y: edge - 1 - turned.x };
        const now = (await signs()).find((sign) => place(sign) === place(turned));
        const middle = await page.evaluate((tile) => window.check.middle(tile), turned);
        check(now && now.text === target.text && Math.hypot(now.left - middle[0], now.top - middle[1]) < 1, `turn ${turn + 1}: "${now?.text}" stands on its tile`);
        check(await textsFit(), `turn ${turn + 1}: the texts fit the sides`);
        if (turn === 0) check((await drawn(turned)).hides, 'turn 1: the sign shows there');
      }
      await own.context.close();
    }
  };

  // ---- part 3: the terrain editor ----

  const LAND = { raise: 2, lower: 3, stretch: 5, level: 1, raiseSea: 6, lowerSea: 7, water: 13, stream: 14, trees: 12, forest: 15 };
  const ORDER = [2, 3, 5, 1, 6, 7, 13, 14, 12, 15];
  const LAND_NAMES = ['上げる', '下げる', '引き伸ばす', '平らにする', '海面を上げる', '海面を下げる', '水', '川', '木', '森'];

  const checkLand = async () => {
    for (const [name, size, density, font] of [...PAGES, ...LOW]) {
      where = name;
      const low = name.startsWith('375x549');
      const own = await openPage(size, density, font);
      const { page } = own;
      const facts = () => page.evaluate(() => window.oldcity2k.editor.facts);
      const editing = () => page.evaluate(() => window.oldcity2k.editor.open);
      /** The altitude with the slope, the ground and the building of each tile. */
      const land = () =>
        page.evaluate(() => {
          const { engine } = window.oldcity2k;
          const { edge } = engine.status();
          const list = Array.from({ length: edge * edge }, (_, at) => {
            const { altitude, ground, building } = engine.query(Math.floor(at / edge), at % edge);
            return [altitude, ground, building];
          });
          return list.map((values) => values.join(' '));
        });
      /** The heights without the slopes, near a tile: a plan that raises only one tile tells its height. */
      const NEAR = 9;
      const heights = (tile) =>
        page.evaluate(([{ x, y }, NEAR]) => {
          const { engine } = window.oldcity2k;
          const list = {};
          for (let at = 0; at < (2 * NEAR + 1) ** 2; at++) {
            const place = { x: x - NEAR + Math.floor(at / (2 * NEAR + 1)), y: y - NEAR + (at % (2 * NEAR + 1)) };
            const own = engine.planLand(2, place, place).tiles.find((one) => one.x === place.x && one.y === place.y);
            list[`${place.x} ${place.y}`] = own.value - Number(own.mark === 1);
          }
          return list;
        }, [tile, NEAR]);
      const same = (one, other) => one.every((value, at) => value === other[at]);
      const picture = () => page.evaluate(() => {
        const { data } = window.oldcity2k.engine.terrainPicture(0);
        return data.reduce((sum, value) => (sum * 31 + value) | 0, 7);
      });
      const plan = () => page.evaluate(() => {
        const { plan } = window.oldcity2k.builder;
        return plan && { state: plan.state, reason: plan.reason, placed: plan.placed, affected: plan.affected, seaLevel: plan.seaLevel, levels: plan.levels, tiles: plan.tiles.filter(({ mark }) => mark === 1 || mark === 3).map(({ x, y }) => [x, y]) };
      });
      const pick = async (tool) => {
        await page.locator(`[data-land="${tool}"]`).tap();
        await wait(250);
      };
      const confirm = async () => {
        await page.locator('#land-confirm').tap();
        await wait(350);
      };
      /** The nearest tile to the middle of the map where the tool changes something. */
      const place = (tool, wide) =>
        page.evaluate(([tool, wide]) => {
          const { engine } = window.oldcity2k;
          const { edge } = engine.status();
          const list = [];
          for (let x = 12; x < edge - 12; x += 2) for (let y = 12; y < edge - 12; y += 2) list.push({ x, y });
          list.sort((a, b) => Math.hypot(a.x - edge / 2, a.y - edge / 2) - Math.hypot(b.x - edge / 2, b.y - edge / 2));
          const middle = window.check.middle;
          /** Water near the tile. */
          const wet = ({ x, y }) => Array.from({ length: 81 }, (_, at) => engine.query(x - 1 + Math.floor(at / 9), y - 1 + (at % 9))).some(({ ground }) => ground !== 1);
          return list.find((tile) => {
            const found = engine.tileAt(...middle(tile));
            if (found?.x !== tile.x || found.y !== tile.y) return false;
            if ((tool === 12 || tool === 15) && wet(tile)) return false;
            const { state, tiles, reason } = engine.planLand(tool, tile, { x: tile.x + wide, y: tile.y + wide });
            return state === 1 && reason === 0 && tiles.filter(({ mark }) => mark === 1).length >= (tool === 15 ? 2 : (wide + 1) ** 2 / 2);
          });
        }, [tool, wide]);
      /** Pull the knob of the finish. */
      const pull = async (dx, dy) => {
        const knob = await page.evaluate(() => {
          const { x, y } = window.oldcity2k.builder.handles.layout().find(({ part }) => part === 'b');
          return [x, y];
        });
        await own.drag(knob, [knob[0] + dx, knob[1] + dy]);
      };

      // a city waits on the larger page; the others come from the first screen
      const waiting = name === '393x852';
      if (waiting) {
        await own.press('見本の都市で始める');
        await own.pause();
        await page.evaluate(() => window.check.show(window.oldcity2k.engine.cityCenter(), 2));
      }
      const home = await page.evaluate(() => ({ x: window.oldcity2k.camera.x, y: window.oldcity2k.camera.y, zoom: window.oldcity2k.camera.zoom, status: window.oldcity2k.engine.status(), saves: window.oldcity2k.cities.saves }));
      const first = waiting && (await own.settled(), await own.in('picture'));
      await page.evaluate(() => (Math.random = () => 0.37));
      if (waiting) {
        await own.press('メニュー');
        await own.press('新しい都市');
      } else await own.press('新しい都市を作る');
      await wait(300);
      await own.fits('a new city');
      const made = await picture();
      if (name === '375x667-dots') await page.screenshot({ path: path.join(output, `screens-${name}-land-new.png`) });

      await own.press('地形を直す');
      check(await editing(), 'the editor opens');
      check((await page.locator('#toast').textContent()).includes('ページを閉じると消えます'), 'it tells that the terrain is not saved');
      check((await page.locator('[data-land]').evaluateAll((list) => list.map((one) => [Number(one.dataset.land), one.textContent]))).every(([tool, text], at) => tool === ORDER[at] && text === LAND_NAMES[at]), 'the ten tools in the upstream order');
      check(await page.evaluate(() => ['#bar', '#layers', '#menu', '#alert', '.tab'].every((name) => { const part = document.querySelector(name); return !part.getClientRects().length || getComputedStyle(part).visibility === 'hidden'; })), 'no time, disaster, information, menu and underground view');
      check(await page.evaluate(() => document.querySelector('#start').hidden), 'the first screen is away');
      await own.settled();
      await own.fits('the editor');
      await own.apart('the editor');
      const level = await page.evaluate(() => window.oldcity2k.engine.terrainFacts().waterLevel);
      check((await own.text('#land-bar')).includes(`海面の高さ ${level + 1}`), `the bar: ${await own.text('#land-bar')}`);
      check(await page.locator('#land-undo button').isDisabled(), 'nothing to take back yet');

      // a finger moves the map; the zoom and the turn work
      const before = await page.evaluate(() => [window.oldcity2k.camera.x, window.oldcity2k.camera.y]);
      await own.drag([120, 300], [200, 250]);
      const after = await page.evaluate(() => [window.oldcity2k.camera.x, window.oldcity2k.camera.y]);
      check(before[0] !== after[0] && (await facts()).edits === 0 && !(await plan()), 'one finger moves the map');

      // leave without an edit: no question
      await own.press('やめる');
      check(!(await editing()) && (await page.locator('#founding').isVisible()) && (await picture()) === made, 'without an edit, the way back has no question');
      check((await page.locator('.edited-note').isVisible()) === false, 'no note then');
      await own.press('地形を直す');

      const quiet = await page.evaluate(() => window.oldcity2k.cities.saves);

      // the ten tools
      for (const tool of ORDER) {
        const label = LAND_NAMES[ORDER.indexOf(tool)];
        const sea = tool === LAND.raiseSea || tool === LAND.lowerSea;
        const point = tool === LAND.stretch || tool === LAND.stream;
        await pick(tool);
        if (tool === LAND.forest) {
          await page.locator('.land-choice').tap();
          await page.getByRole('radio', { name: '範囲' }).tap();
          await page.locator('.land-choice').tap();
          await wait(250);
        }
        const start = await land();
        const tile = sea ? null : await place(tool, point ? 0 : 3);
        const from = tile && (await heights(tile));
        if (!sea) {
          if (!tile) {
            check(false, `${label}: no place`);
            continue;
          }
          await own.tap(await own.in('show', tile, 1));
          await own.settled();
          await own.apart(`${label}, one place`);
          if (!point) await pull(0, low ? 40 : 64);
        }
        const wanted = await plan();
        const text = await own.text('#dock');
        check(wanted?.state === 1 && wanted.tiles.length > 0, `${label}: a plan of ${wanted?.tiles.length} tiles: ${text}`);
        check(same(start, await land()), `${label}: the plan changes nothing`);
        await own.fits(label);
        await own.apart(label);
        if ((name === '393x852' && tool === LAND.raise) || (name === '375x667-dots' && tool === LAND.raiseSea)) await own.shot(`${name}-land-${tool === LAND.raise ? 'raise' : 'sea'}`);
        await confirm();
        const done = await land();
        const edge = Math.sqrt(done.length);
        const high = tile && (await heights(tile));
        // a new slope alone is no change of a plan
        const bare = (value) => value.split(' ').slice(1).join(' ');
        const changed = done.flatMap((value, at) => {
          const name = `${Math.floor(at / edge)} ${at % edge}`;
          if (bare(value) !== bare(start[at])) return [name];
          if (sea || value === start[at]) return high && from[name] !== high[name] ? [name] : [];
          return name in high && from[name] === high[name] ? [] : [name];
        });
        const planned = new Set(wanted.tiles.map(([x, y]) => `${x} ${y}`));
        check(changed.length > 0 && changed.length === planned.size && changed.every((tile) => planned.has(tile)), `${label}: the edit changes the ${planned.size} tiles of the plan (${changed.length})`);
        if (sea) {
          const now = await facts();
          check(now.seaLevel === wanted.seaLevel && (await own.text('#land-bar')).includes(`海面の高さ ${now.seaLevel + 1}`), `${label}: the bar tells ${now.seaLevel + 1}`);
        }
        await own.settled();
        const edited = await own.in('picture');
        check((await own.in('stale')) === 0, `${label}: the picture is as a new paint of everything`);
        await page.locator('#land-undo button').tap();
        await wait(300);
        check(same(start, await land()), `${label}: 1つ戻す takes it back`);
        check(await page.locator('#land-undo button').isDisabled(), `${label}: only the last edit`);
        // the same edit again gives the same land
        if (sea) await confirm();
        else {
          await page.evaluate(([a, tiles]) => {
            const { builder } = window.oldcity2k;
            builder.select(a, tiles);
          }, await page.evaluate(() => [window.oldcity2k.builder.a, window.oldcity2k.builder.b]));
          await wait(100);
        }
        await confirm();
        check(same(done, await land()), `${label}: the same edit again gives the same land`);
        await own.settled();
        check((await own.in('picture')) === edited, `${label}: and the same picture`);
      }
      const count = (await facts()).edits;
      check(count === 10, `${count} edits`);

      // the options
      await pick(LAND.forest);
      await page.locator('.land-choice').tap();
      await wait(250);
      check((await page.locator('.land-options').isVisible()) && (await page.locator('.land-choice').getAttribute('aria-expanded')) === 'true', 'the options open');
      await own.fits('the options of the forest');
      await own.apart('the options of the forest');
      const forest = await place(LAND.forest, 3);
      await own.tap(await own.in('show', forest, 1, low ? 90 : 0));
      check((await plan())?.state === 1, 'a plan of a forest');
      await own.fits('the options of the forest, and a plan');
      await own.apart('the options of the forest, and a plan');
      if (name === '375x549') await own.shot(`${name}-land-forest`);
      const brushes = {};
      const tilesOf = async () => {
        await wait(200);
        const now = await page.evaluate(() => window.oldcity2k.builder.plan);
        return new Set(now.tiles.map(({ x, y }) => `${x} ${y}`)).size;
      };
      await pick(LAND.water);
      await page.locator('.land-choice').tap();
      await wait(250);
      // away from the options, which cover the middle of a low screen
      const up60 = low ? 60 : 0;
      await own.tap(await own.in('show', await place(LAND.water, 3), 1, up60));
      await page.locator('.land-options input').evaluate((input) => { input.value = '15'; input.dispatchEvent(new Event('input')); });
      brushes.round = await tilesOf();
      await page.getByRole('radio', { name: '四角い筆' }).tap();
      brushes.square = await tilesOf();
      await page.getByRole('radio', { name: '範囲' }).tap();
      brushes.area = await tilesOf();
      check(brushes.square === 225 && brushes.round < 200 && brushes.round > 150 && brushes.area === 1, `the brushes of the width 15: ${JSON.stringify(brushes)}`);
      check(!(await page.locator('.land-options .slider').isVisible()), 'the area has no width');
      await page.getByRole('radio', { name: '丸い筆' }).tap();
      // the button comes to the same place, and takes no quick second press (../stage7-small.md)
      await wait(300);
      await page.getByRole('button', { name: '幅を減らす' }).tap();
      await wait(150);
      check((await own.text('.land-choice')).includes('丸 幅14'), `the button tells it: ${await own.text('.land-choice')}`);
      await wait(150);
      await own.fits('the options of the water, and a plan');
      await own.apart('the options of the water, and a plan');
      if (name === '375x549-dots') await own.shot(`${name}-land-options`);
      await own.press('取消');
      await pick(LAND.stretch);
      await page.locator('.land-choice').tap();
      await wait(200);
      await page.locator('.land-options input').evaluate((input) => { input.value = '4'; input.dispatchEvent(new Event('input')); });
      const peak = await place(LAND.stretch, 0);
      await own.tap(await own.in('show', peak, 1, up60));
      const up = await plan();
      await page.getByRole('radio', { name: '下げる' }).tap();
      await wait(200);
      const down = await plan();
      check(up.levels === 4 && down.levels < 0 && down.levels >= -4, `the stretch: ${up.levels}, ${down.levels}, ${await own.text('#dock')}`);
      await own.fits('the options of the stretch, and a plan');
      if (name === '393x852') await own.shot(`${name}-land-stretch`);
      // a plan stays on its land in a turn
      const turnedAt = await page.evaluate(() => ({ ...window.oldcity2k.builder.a }));
      await own.press('右に回す');
      await wait(200);
      const now = await page.evaluate(() => ({ ...window.oldcity2k.builder.a, edge: window.oldcity2k.engine.status().edge }));
      check(now.x === now.edge - 1 - turnedAt.y && now.y === turnedAt.x && (await plan()).levels === down.levels, 'the plan turns with the land');
      await own.press('左に回す');
      await own.press('取消');

      // a refusal
      await pick(LAND.level);
      await page.locator('.land-choice').tap();
      await page.getByRole('radio', { name: '範囲' }).tap();
      await page.evaluate(() => {
        const { builder } = window.oldcity2k;
        const { x, y } = window.check.show && window.oldcity2k.engine.tileAt(window.oldcity2k.camera.x, window.oldcity2k.camera.y);
        builder.select({ x, y }, { x, y });
      });
      await wait(200);
      check((await plan()).state === 0 && (await page.locator('#land-confirm').isDisabled()) && (await own.text('#dock')).includes('もう平らです'), `a refusal: ${await own.text('#dock')}`);
      // the whole map at once
      const whole = await page.evaluate(() => {
        const { builder, engine } = window.oldcity2k;
        const far = engine.status().edge - 1;
        const start = performance.now();
        builder.select({ x: 0, y: 0 }, { x: far, y: far });
        return performance.now() - start;
      });
      console.log(`     a plan for the whole map: ${whole.toFixed(1)} ms`);
      await own.press('取消');

      // the hidden parts of the editor
      await page.locator('.land-choice').tap();
      await wait(200);
      check(!(await page.locator('.land-options').isVisible()) && (await page.locator('#views').isVisible()), 'the options close');
      await page.locator('#views button').tap();
      check((await page.locator('#view-board button:visible').allTextContents()).join() === '水を隠す,木を隠す', 'the board has only the water and the trees');
      await own.apart('the board in the editor');
      await page.locator('#views button').tap();

      check((await page.evaluate(() => window.oldcity2k.cities.saves)) === quiet, 'no save while the editor is open');

      // leave: keep, then drop
      const keptLand = await page.evaluate(() => window.oldcity2k.engine.terrainFacts());
      await own.press('やめる');
      await own.fits('the question of the way out');
      if (name === '375x667-dots') await own.shot(`${name}-land-leave`);
      await own.press('編集を続ける');
      check(await editing(), 'the editor can go on');
      await own.press('やめる');
      await own.press('編集を残して戻る');
      const kept = await picture();
      check(!(await editing()) && kept !== made && (await page.locator('.edited-note').isVisible()), 'back with the edits: the picture has them, and a note');
      await own.fits('a new city with edits');
      if (name === '393x852') await page.screenshot({ path: path.join(output, `screens-${name}-land-kept.png`) });
      await own.press('地形を直す');
      check(JSON.stringify(await page.evaluate(() => window.oldcity2k.engine.terrainFacts())) === JSON.stringify(keptLand), 'the editor opens with the kept edits');
      await pick(LAND.raiseSea);
      await confirm();
      await own.press('やめる');
      await own.press('編集を捨てて戻る');
      check(!(await editing()) && (await picture()) === kept && (await page.locator('.edited-note').isVisible()), 'back without the edits of this time: the kept ones stay');

      // the edits go when the settings make another terrain
      await page.locator('#founding .slider button').first().tap();
      await wait(300);
      check((await picture()) !== kept && !(await page.locator('.edited-note').isVisible()), 'another setting makes a new terrain, without the note');
      const fresh = await picture();
      await own.press('地形を直す');
      await pick(LAND.raiseSea);
      await confirm();
      await own.press('やめる');
      await own.press('編集を捨てて戻る');
      check((await picture()) === fresh && !(await page.locator('.edited-note').isVisible()), 'back without the only edits: the first terrain, and no note');

      // the city that waited, or the first screen
      await page.locator('#founding header button').tap();
      await wait(300);
      if (waiting) {
        await own.settled();
        const back = await page.evaluate(() => ({ x: window.oldcity2k.camera.x, y: window.oldcity2k.camera.y, zoom: window.oldcity2k.camera.zoom, status: window.oldcity2k.engine.status() }));
        check(JSON.stringify(back.status) === JSON.stringify(home.status) && back.zoom === home.zoom && Math.hypot(back.x - home.x, back.y - home.y) < 0.01 && (await own.in('picture')) === first, 'the city that waited is as before');
        await own.press('メニュー');
        await own.press('新しい都市');
      } else {
        check((await page.locator('#start').isVisible()) && (await page.evaluate(() => getComputedStyle(document.querySelector('#tools')).visibility)) === 'hidden', 'the first screen is as before');
        await own.press('新しい都市を作る');
      }

      // begin on the edited terrain
      await wait(300);
      await page.locator('#founding .name-input').fill('地形の試験');
      await own.press('地形を直す');
      await pick(LAND.raiseSea);
      await confirm();
      await pick(LAND.raise);
      await own.tap(await own.in('show', await place(LAND.raise, 3), 1));
      await pull(0, 40);
      await confirm();
      const feet = () =>
        page.evaluate(() => {
          const { engine } = window.oldcity2k;
          const { edge } = engine.status();
          return Array.from({ length: edge * edge }, (_, at) => engine.query(Math.floor(at / edge), at % edge).altitude);
        });
      const [wish, wishFeet] = [await land(), await feet()];
      await page.locator('#land-bar .primary').tap();
      await page.waitForFunction(() => window.oldcity2k.cities.current?.name === '地形の試験' && !window.oldcity2k.editor.open);
      await wait(400);
      const ground = (list) => list.map((value) => value.split(' ').slice(1).join(' '));
      check(same(ground(wish), ground(await land())) && same(wishFeet, await feet()), 'the city begins on the edited terrain');
      check(!(await page.locator('#founding').isVisible()) && (await page.locator('.tab').first().isVisible()) && !(await page.locator('#land-bar').isVisible()) && !(await page.locator('.land-dock').isVisible()), 'the page of the city is back');
      await own.settled();
      await own.apart('the new city');
      await own.fits('the new city');
      check(await page.evaluate(() => window.oldcity2k.cities.saves > 0 && !window.oldcity2k.cities.failing), 'it is saved');
      const picks = await page.evaluate(() => {
        const { builder, engine } = window.oldcity2k;
        const { x, y } = engine.cityCenter();
        builder.pick(engine.tools().find(({ tool }) => tool === 2));
        builder.select({ x, y }, { x: x + 40 > 127 ? x - 40 : x + 40, y });
        const { limited } = builder;
        builder.pick(null);
        return limited;
      });
      check(picks, 'the land tools of the city keep their limit');
      await page.evaluate(() => window.oldcity2k.cities.save());
      const day = await page.evaluate(() => window.oldcity2k.engine.status().ageInDays);
      check(await page.evaluate(() => window.oldcity2k.status.speed === 2), 'the time runs slowly, as in each new city');
      await page.waitForFunction((day) => window.oldcity2k.status.ageInDays > day, day);
      await own.pause();
      await page.evaluate(() => window.oldcity2k.cities.save());
      const old = await land();
      await own.reload();
      check((await page.evaluate(() => window.oldcity2k.cities.current?.name)) === '地形の試験' && same(old, await land()), 'it opens again after a new start');
      check(same(wishFeet, await feet()), 'with the edited heights');
      await own.context.close();
    }
  };

  if (!only || only === '1') await checkViews();
  if (!only || only === '2') await checkNeighbors();
  if (!only || only === '3') await checkLand();

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  if (problems.length) process.exit(1);
  console.log('all passed');
};

main().catch(async (error) => {
  console.error(error);
  await lastPage?.screenshot({ path: path.join(output, 'failure.png') }).catch(() => undefined);
  process.exit(1);
});
