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
    show(tile, zoom = 2) {
      camera.stop();
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
      camera.goTo(...middle(tile));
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

  if (!only || only === '1') await checkViews();
  if (!only || only === '2') await checkNeighbors();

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
