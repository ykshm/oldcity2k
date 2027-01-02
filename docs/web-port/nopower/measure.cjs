// Measures the mark of the buildings without electricity on the page of web/dist in
// headless Chrome: its colors in the two states, and when it changes. Refer to ../nopower.md.
//
// node measure.cjs <web/dist> <output file>
const fs = require('node:fs');
const os = require('node:os');
const { begin, wait } = require('../pc/page.cjs');

const [dist, output] = process.argv.slice(2);
const SPEEDS = ['停止', 'ゆっくり', 'ふつう', '速い', '最速'];
const lines = [];
const say = (text) => {
  console.log(text);
  lines.push(text);
};

/** Helpers in the page. */
function helpers() {
  const { engine, camera, map } = window.oldcity2k;
  const canvas = document.querySelector('#map');
  const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const read = (x, y, width, height) => {
    [copy.canvas.width, copy.canvas.height] = [width, height];
    copy.drawImage(canvas, -x, -y);
    return copy.getImageData(0, 0, width, height).data;
  };
  const light = ([r, g, b]) => {
    const part = (value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
  };
  let marks = [];
  window.mark = {
    /** The places of whole marks, in pixels of the large graphics, near the middle of the city. */
    find(skip = 0) {
      const center = engine.cityCenter();
      const [cx, cy] = engine.tileCorners(center.x, center.y)[0];
      const [left, top, size] = [Math.round(cx) - 768, Math.round(cy) - 768, 1536];
      const [one, other] = [0, 4].map((frame) => new Uint8ClampedArray(engine.paint(2, left, top, size, size, frame).data));
      const is = (data, at, [r, g, b]) => data[at] === r && data[at + 1] === g && data[at + 2] === b;
      const on = new Uint8Array(size * size);
      for (let at = 0; at < size * size; at++) on[at] = Number(is(one, at * 4, [64, 16, 3]) && is(other, at * 4, [13, 3, 1]));
      // the shape of the bolt: its first row has six pixels from column 14, its second row five from column 13
      const rows = [[0, 14, 6], [1, 13, 5], [2, 11, 8], [3, 13, 3], [4, 12, 1]];
      marks = [];
      for (let y = 0; y < size - 16; y++)
        for (let x = 0; x < size - 32; x++) {
          if (rows.every(([row, from, count]) => Array.from({ length: count }, (_, step) => on[(y + row) * size + x + from + step]).every(Boolean))) marks.push([left + x, top + y]);
        }
      const away = ([x, y]) => Math.hypot(x - cx, y - cy);
      marks.sort((a, b) => away(a) - away(b));
      // another mark after a try that failed
      marks.splice(0, Math.min(skip, marks.length - 1));
      return marks.length;
    },
    /** The mark that was watched is where it was. */
    stays() {
      const [x, y] = marks[0];
      window.mark.find();
      return marks.some((mark) => mark[0] === x && mark[1] === y);
    },
    show(zoom) {
      camera.stop();
      camera.zoomAt(zoom, camera.middleX, camera.middleY);
      camera.goTo(marks[0][0] + 16, marks[0][1] + 3);
      return map.view;
    },
    ready: () => map.complete && map.queue.length === 0 && !camera.moving,
    /** Each frame of the screen: the pixels of the bolt. */
    async watch(time) {
      const [x, y] = marks[0];
      const size = [4, 2, 1][map.view];
      // the pixels of the bolt in the graphics size of this zoom, from the engine
      const [column, row] = [Math.floor((x + 10) / size), Math.floor(y / size)];
      const [columns, rows] = [10 / size + 1, 8 / size + 1].map(Math.ceil);
      const [one, other] = [0, 4].map((frame) => engine.paint(map.view, column, row, columns, rows, frame).data.slice());
      const places = [];
      for (let at = 0; at < columns * rows; at++) {
        if (one[at * 4] <= other[at * 4] + 9) continue;
        places.push(camera.toScreen((column + (at % columns) + 0.5) * size, (row + Math.floor(at / columns) + 0.5) * size).map((value) => Math.ceil(value * camera.density) - 1));
      }
      // the mark has gone since `find`
      if (places.length === 0) return { shots: 0 };
      const [left, top] = [0, 1].map((axis) => Math.min(...places.map((place) => place[axis])));
      const [width, height] = [0, 1].map((axis) => Math.max(...places.map((place) => place[axis])) + 1 - [left, top][axis]);
      const pick = (data) => Uint8ClampedArray.from(places.flatMap(([px, py]) => [0, 1, 2, 3].map((step) => data[((py - top) * width + px - left) * 4 + step])));
      const shots = [];
      const begin = performance.now();
      await new Promise((resolve) => {
        const step = (now) => {
          shots.push({ now: now - begin, data: pick(read(left, top, width, height)) });
          if (now - begin < time) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
      const first = shots[0].data;
      // the pixels that change, and the states that the whole rectangle takes
      const changed = [];
      for (let at = 0; at < first.length; at += 4) if (shots.some(({ data }) => data[at] !== first[at] || data[at + 1] !== first[at + 1] || data[at + 2] !== first[at + 2])) changed.push(at);
      const states = new Map();
      const changes = [];
      let last = null;
      for (const { now, data } of shots) {
        const key = changed.map((at) => `${data[at]},${data[at + 1]},${data[at + 2]}`).join(' ');
        if (key !== last && last !== null) changes.push(now);
        last = key;
        const state = states.get(key) ?? { frames: 0, data };
        state.frames++;
        states.set(key, state);
      }
      const common = ({ data }) => {
        const counts = new Map();
        for (const at of changed) counts.set(`${data[at]},${data[at + 1]},${data[at + 2]}`, (counts.get(`${data[at]},${data[at + 1]},${data[at + 2]}`) ?? 0) + 1);
        return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
      };
      const gaps = changes.slice(1).map((now, at) => now - changes[at]);
      return {
        shots: shots.length,
        pixels: changed.length,
        all: first.length / 4,
        states: [...states.values()].map((state) => {
          const values = changed.map((at) => [state.data[at], state.data[at + 1], state.data[at + 2]]);
          const mean = [0, 1, 2].map((axis) => Math.round(values.reduce((sum, value) => sum + value[axis], 0) / values.length));
          return { frames: state.frames, common: common(state), mean: mean.join(','), light: values.reduce((sum, value) => sum + light(value), 0) / values.length };
        }),
        half: gaps.length ? gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length : 0,
      };
    },
  };
}

const text = ({ shots, pixels, all, states, half }) =>
  states.length < 2
    ? `変化なし(${shots}こまを見た)`
    : `変わる画素 ${pixels}/${all}、${states.map(({ frames, common, mean, light }) => `[多い色 ${common} 平均 ${mean} 輝度 ${light.toFixed(4)} ${frames}こま]`).join(' ')}、切り替わりの間隔 ${half.toFixed(0)}ms`;

const main = async () => {
  const { openPage, sample, problems, finish } = await begin(dist, os.tmpdir());
  const screens = [
    ['PC向け 1280x800', { width: 1280, height: 800 }, {}],
    ['スマホ向け 393x852', { width: 393, height: 852 }, { deviceScaleFactor: 3, isMobile: true, hasTouch: true }],
  ];

  for (const [name, size, options] of screens) {
    const own = await openPage(size, {}, options);
    const { page } = own;
    await sample(own);
    await page.evaluate(helpers);
    const phone = options.isMobile;
    /** 1 stops the time. The buttons: the page does not see a call of the engine. */
    const speed = async (value) => {
      if ((await own.run(() => window.oldcity2k.status.speed)) === value) return;
      if (phone && value > 1) {
        await page.getByRole('button', { name: '速さを選ぶ', exact: true }).first().tap();
        await wait(300);
      }
      const name = phone && value === 1 ? '止める' : SPEEDS[value - 1];
      await page.getByRole('button', { name, exact: true }).first().click();
      await page.waitForFunction((value) => window.oldcity2k.status.speed === value, value);
      await wait(300);
    };
    const at = async (zoom) => {
      const view = await own.run((zoom) => window.mark.show(zoom), zoom);
      await own.frames();
      await page.waitForFunction(() => window.mark.ready());
      return view;
    };
    await page.waitForFunction(() => window.oldcity2k.animation.facts.ready);
    say(`== ${name}`);
    // the first days of the city decide which buildings have electricity
    await speed(5);
    await wait(4000);
    /** Watch a mark that is still there at the end. */
    const watch = async (label, zoom, value, time) => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const count = await own.run((skip) => window.mark.find(skip), attempt);
        if (!count) return say(`  ${label}: 印が無い`);
        await at(zoom);
        await speed(value);
        await wait(300);
        const seen = await own.run((time) => window.mark.watch(time), time);
        if (seen.shots && (await own.run(() => window.mark.stays()))) return say(`  ${label}: ${text(seen)}`);
      }
      say(`  ${label}: 見ている間に印が消えた`);
    };

    for (let turns = 0; turns < 4; turns++) {
      say(`${turns}回転`);

      for (const zoom of turns ? [1] : [0.25, 0.5, 1, 2, 4]) {
        await watch(`拡大率 ${zoom} 時間を進める`, zoom, 2, 4200);
        if (!turns) await watch(`拡大率 ${zoom} 時間を止める`, zoom, 1, 1200);
      }
      if (turns === 0) {
        for (const value of [3, 4, 5]) await watch(`拡大率 1 速さ「${SPEEDS[value - 1]}」`, 1, value, 3200);
        await own.run(() => window.oldcity2k.animation.turn(false));
        await watch('拡大率 1 「動く絵」を切る', 1, 2, 2200);
        await own.run(() => window.oldcity2k.animation.turn(true));
      }
      await page.locator('[aria-label="右に回す"]:visible').first().click();
      await wait(600);
    }
    await page.context().close();
  }

  fs.writeFileSync(output, `${lines.join('\n')}\n`);
  await finish();
  process.exit();
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
