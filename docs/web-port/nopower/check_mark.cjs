// Checks the mark of the buildings without electricity on the page of web/dist in
// headless Chrome: its two colors, when it changes, and where it is. Refer to ../nopower.md.
//
// node check_mark.cjs <web/dist> <output folder>
const fs = require('node:fs');
const path = require('node:path');
const { begin, near, wait } = require('../pc/page.cjs');

const [dist, output] = process.argv.slice(2);
const YELLOW = '255,249,6';
const BROWN = '64,16,3';
const NOTICE = '電気が来ていない印(稲妻の形)は、色を変えたものです。点滅の前半を暗い茶から黄に、後半をほぼ黒から暗い茶に変えました。';

/** The smallest house. Below it are roads, wires and trees, which have no mark. */
const FIRST_BUILDING = 112;
/** The tiles along a side of each building, from the width of its picture. */
const sides = [];
for (const { id, logical_size } of JSON.parse(fs.readFileSync(path.join(__dirname, '../../../packs/standalone-graphics/graphics/pack.json'), 'utf8')).master_sprites) if (id < 1256) sides[id - 1000] = logical_size[0] / 32;

/** Helpers in the page. */
function helpers([sides, FIRST_BUILDING]) {
  const { engine, camera, map } = window.oldcity2k;
  const canvas = document.querySelector('#map');
  const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  // the columns of the bolt in each row of the picture, 23 pixels
  const BOLT = [[14, 6], [13, 5], [11, 8], [13, 3], [12, 1]];
  const PIXELS = BOLT.flatMap(([from, count], row) => Array.from({ length: count }, (_, step) => [from + step, row]));
  const color = (data, at) => `${data[at]},${data[at + 1]},${data[at + 2]}`;
  const [YELLOW, BROWN] = ['255,249,6', '64,16,3'];
  let marks = [];
  let watched = null;
  window.mark = {
    /** Every pixel of the large graphics that is yellow in the first half of a second and
     * brown in the second belongs to the bolt on a building without electricity. */
    find(skip = 0) {
      const edge = engine.status().edge;
      const { width, height } = engine.viewSize(2);
      const on = new Uint8Array(width * height);
      const SIZE = 512;
      for (let top = 0; top < height; top += SIZE)
        for (let left = 0; left < width; left += SIZE) {
          const [columns, rows] = [Math.min(SIZE, width - left), Math.min(SIZE, height - top)];
          const [one, other] = [0, 4].map((frame) => engine.paint(2, left, top, columns, rows, frame).data.slice());
          for (let at = 0; at < columns * rows; at++) if (color(one, at * 4) === YELLOW && color(other, at * 4) === BROWN) on[(top + Math.floor(at / columns)) * width + left + (at % columns)] = 1;
        }
      const facts = { dark: 0, lit: 0, marks: 0, stray: 0 };
      const covered = new Uint8Array(width * height);
      const seen = new Uint8Array(edge * edge);
      marks = [];
      for (let x = 0; x < edge; x++)
        for (let y = 0; y < edge; y++) {
          const { building } = engine.query(x, y);
          if (building < FIRST_BUILDING || seen[x * edge + y]) continue;
          // the first tile that is not seen yet is the back corner of its building
          const side = sides[building];
          for (let step = 0; step < side * side; step++) seen[(x + Math.floor(step / side)) * edge + y + (step % side)] = 1;
          // the painter looks at the tile of the left corner
          const { powered } = engine.query(x, y + side - 1);
          facts[powered ? 'lit' : 'dark']++;
          if (powered) continue;
          // the mark is as large as a tile, and lies one pixel below the front tile of the building
          const corners = engine.tileCorners(x + side - 1, y + side - 1);
          const [left, top] = [0, 1].map((axis) => Math.min(...corners.map((corner) => corner[axis])) + axis);
          const places = PIXELS.map(([column, row]) => (top + row) * width + left + column);
          for (const place of places) covered[place] = 1;
          // whole, when no building in front hides a part
          if (places.every((place) => on[place])) marks.push([left, top]);
        }
      facts.marks = marks.length;
      facts.stray = on.reduce((sum, value, at) => sum + Number(value && !covered[at]), 0);
      const center = engine.cityCenter();
      const [cx, cy] = engine.tileCorners(center.x, center.y)[0];
      const away = ([x, y]) => Math.hypot(x - cx, y - cy);
      marks.sort((a, b) => away(a) - away(b));
      // another mark after a try that failed
      watched = marks[Math.min(skip, marks.length - 1)];
      return facts;
    },
    /** The mark that was watched is where it was. */
    stays() {
      const before = watched;
      window.mark.find();
      const stays = marks.some((mark) => mark[0] === before[0] && mark[1] === before[1]);
      watched = before;
      return stays;
    },
    show(zoom) {
      camera.stop();
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
      camera.goTo(watched[0] + 16, watched[1] + 3);
    },
    ready: () => map.complete && map.queue.length === 0 && !camera.moving,
    /** The places on the canvas of the pixels of the bolt that keep their color at this zoom. */
    places() {
      const [x, y] = watched;
      const size = [4, 2, 1][map.view];
      const [column, row] = [Math.floor((x + 10) / size), Math.floor(y / size)];
      const [columns, rows] = [10 / size + 1, 8 / size + 1].map(Math.ceil);
      const frames = Array.from({ length: 8 }, (_, frame) => engine.paint(map.view, column, row, columns, rows, frame).data.slice());
      const places = [];
      for (let at = 0; at < columns * rows; at++) {
        if (!frames.every((data, frame) => color(data, at * 4) === (frame < 4 ? YELLOW : BROWN))) continue;
        places.push(camera.toScreen((column + (at % columns) + 0.5) * size, (row + Math.floor(at / columns) + 0.5) * size).map((value) => Math.ceil(value * camera.density) - 1));
      }
      return places;
    },
    /** The colors of the bolt on the canvas now. */
    colors(places) {
      const [left, top] = [0, 1].map((axis) => Math.min(...places.map((place) => place[axis])));
      const [width, height] = [0, 1].map((axis) => Math.max(...places.map((place) => place[axis])) + 1 - [left, top][axis]);
      [copy.canvas.width, copy.canvas.height] = [width, height];
      copy.drawImage(canvas, -left, -top);
      const { data } = copy.getImageData(0, 0, width, height);
      return [...new Set(places.map(([x, y]) => color(data, ((y - top) * width + x - left) * 4)))].join(' ');
    },
    /** The colors in each frame of the screen, and the times between two changes. */
    async watch(time) {
      const places = window.mark.places();
      if (places.length === 0) return { places: 0, colors: [], gaps: [] };
      const changes = [];
      const colors = new Set();
      let last = null;
      const begin = performance.now();
      await new Promise((resolve) => {
        const step = (now) => {
          const seen = window.mark.colors(places);
          colors.add(seen);
          if (last !== null && seen !== last) changes.push(now);
          last = seen;
          if (now - begin < time) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
      return { places: places.length, colors: [...colors].sort(), gaps: changes.slice(1).map((now, at) => now - changes[at]) };
    },
    /** A piece of the map around the mark, three times as large, when the mark has this color. */
    async picture(wanted) {
      const places = window.mark.places();
      while (window.mark.colors(places) !== wanted) await new Promise(requestAnimationFrame);
      const [x, y] = places[0];
      const art = document.createElement('canvas').getContext('2d');
      [art.canvas.width, art.canvas.height] = [720, 480];
      art.imageSmoothingEnabled = false;
      art.drawImage(canvas, x - 120, y - 80, 240, 160, 0, 0, 720, 480);
      return art.canvas.toDataURL('image/png').split(',')[1];
    },
  };
}

const main = async () => {
  const { state, check, openPage, sample, finish } = await begin(dist, output);
  const screens = [
    ['PC向け', { width: 1280, height: 800 }, {}],
    ['スマホ向け', { width: 393, height: 852 }, { deviceScaleFactor: 3, isMobile: true, hasTouch: true }],
  ];

  for (const [name, size, options] of screens) {
    state.where = name;
    const own = await openPage(size, {}, options);
    const { page } = own;
    await sample(own);
    await page.evaluate(helpers, [sides, FIRST_BUILDING]);
    const phone = Boolean(options.isMobile);
    /** 1 stops the time, 2 is the slowest speed. The buttons: the page does not see a call of the engine. */
    const speed = async (value) => {
      if ((await own.run(() => window.oldcity2k.status.speed)) === value) return;
      if (phone && value > 1) {
        await page.getByRole('button', { name: '速さを選ぶ', exact: true }).first().tap();
        await wait(300);
      }
      const label = phone && value === 1 ? '止める' : ['停止', 'ゆっくり', 'ふつう', '速い', '最速'][value - 1];
      await page.getByRole('button', { name: label, exact: true }).first().click();
      await page.waitForFunction((value) => window.oldcity2k.status.speed === value, value);
      await wait(300);
    };
    /** Watch a mark that is still there at the end. */
    const watch = async (zoom, value, time) => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const { marks } = await own.run((skip) => window.mark.find(skip), attempt);
        if (!marks) return { places: 0, colors: [], gaps: [] };
        await own.run((zoom) => window.mark.show(zoom), zoom);
        await own.frames();
        await page.waitForFunction(() => window.mark.ready());
        await speed(value);
        await wait(300);
        const seen = await own.run((time) => window.mark.watch(time), time);
        if (seen.places && (await own.run(() => window.mark.stays()))) return seen;
      }
      return { places: 0, colors: [], gaps: [] };
    };
    const blinks = ({ places, colors, gaps }, text) => {
      const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
      // At zoom 0.5 on the large screen, headless Chrome without a graphics card shows some frames
      // late, before the colors were changed too. Below a second, no half is left out.
      const even = gaps.length >= 5 && near(mean, 500, 60) && gaps.every((gap) => gap < 1000);
      check(places > 0 && colors.join(' ') === [YELLOW, BROWN].sort().join(' ') && even, `${text}: ${places} pixels are ${colors.join(' then ')}, ${mean.toFixed(0)} ms each (${gaps.map((gap) => gap.toFixed(0)).join(' ')})`);
    };
    const stands = ({ places, colors }, wanted, text) => check(places > 0 && colors.length === 1 && wanted.includes(colors[0]), `${text}: ${places} pixels stay ${colors.join(' / ')}`);

    await page.waitForFunction(() => window.oldcity2k.animation.facts.ready);
    // the first days of the city decide which buildings have electricity
    await speed(5);
    await wait(4000);

    for (let turns = 0; turns < 4; turns++) {
      await speed(1);
      // the engine keeps the picture that `find` reads up to date only while the page shows it
      await own.run(() => window.oldcity2k.camera.zoomAt(1, window.oldcity2k.camera.middleX, window.oldcity2k.camera.middleY));
      await own.frames();
      await page.waitForFunction(() => window.mark.ready());
      const { dark, lit, marks, stray } = await own.run(() => window.mark.find());
      check(marks > 0 && lit > 0 && stray === 0, `turn ${turns}: ${dark} buildings without electricity show ${marks} whole marks, ${lit} with it none, ${stray} pixels elsewhere`);
      for (const zoom of [0.5, 1, 2]) blinks(await watch(zoom, 2, 3800), `turn ${turns}, zoom ${zoom}`);

      if (turns === 0) {
        for (const zoom of [0.5, 1, 2]) stands(await watch(zoom, 1, 1500), [YELLOW, BROWN], `time stands, zoom ${zoom}`);
        await own.run(() => window.oldcity2k.animation.turn(false));
        for (const zoom of [0.5, 1, 2]) stands(await watch(zoom, 2, 1500), [YELLOW], `moving pictures off, zoom ${zoom}`);
        await own.run(() => window.oldcity2k.animation.turn(true));
        if (!phone)
          for (const zoom of [1, 0.5]) {
            await watch(zoom, 2, 300);
            for (const [half, color] of [['first', YELLOW], ['second', BROWN]]) fs.writeFileSync(path.join(output, `after-${zoom}-${half}.png`), Buffer.from(await own.run((color) => window.mark.picture(color), color), 'base64'));
          }
      }

      await page.locator('[aria-label="右に回す"]:visible').first().click();
      await wait(600);
    }

    if (!phone) {
      await own.menu('ヘルプ', 'ライセンス');
      check((await own.text('#sheet-body')).includes(NOTICE), 'the licenses tell of the other colors');
    }
    await page.context().close();
  }
  const notices = fs.readFileSync(path.join(dist, 'licenses/THIRD_PARTY_NOTICES.txt'), 'utf8');
  state.where = 'web/dist';
  check(/## Graphics of the web version[\s\S]*Daniel Gimmer[\s\S]*255,249,6 \(yellow\) instead of 64,16,3/.test(notices), 'licenses/THIRD_PARTY_NOTICES.txt tells of the other colors');
  await finish();
  process.exit();
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
