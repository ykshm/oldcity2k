// Lowers land and builds on it, on both screens of web/dist in headless Chrome: the place under
// the mouse or the finger must be the tile that the picture shows there. Refer to
// ../pump-after-lowering.md.
//
// node check_lowering.cjs <web/dist> <output folder>
const { begin, wait } = require('./page.cjs');

const [LEVEL, LOWER, PUMP, TOWER, POLICE] = [1, 3, 49, 50, 156];
const PUMP_BUILDING = 220;
/** One level of the land in the large picture, and in the feet of a query. */
const [STEP, FEET] = [12, 100];
const TEXT = { 1: '資金', 3: '斜面', 4: '水', 5: 'ほかの物' };

(async () => {
  const { state, check, openPage, sample, finish } = await begin(process.argv[2], process.argv[3]);

  /** In the page: places, and where the picture shows them, without the function that is checked. */
  const helpers = () => {
    const { engine, camera } = window.oldcity2k;
    const views = () => [0, 1, 2].forEach((view) => engine.openView(view));
    const middle = (x, y) => engine.tileCorners(x, y).reduce((sum, corner) => [sum[0] + corner[0] / 4, sum[1] + corner[1] / 4], [0, 0]);
    const all = () => Array.from({ length: 128 * 128 }, (_, at) => engine.tileCorners(at >> 7, at & 127).join()).join(' ');
    const flat = (x, y) => engine.plan(49, { x, y }, { x, y }, {}).state === 1 && engine.query(x, y).altitude;
    const start = new Map();
    window.lowering = {
      /** The middle of a flat tile that was flat when the city opened. Between two tiles with .5. */
      at(x, y, step, feet) {
        if (x % 1) {
          const [one, other] = [this.at(Math.floor(x), Math.floor(y), step, feet), this.at(Math.ceil(x), Math.ceil(y), step, feet)];
          return [(one[0] + other[0]) / 2, (one[1] + other[1]) / 2];
        }
        const [left, top, altitude] = start.get(`${x} ${y}`);
        return [left, top + ((altitude - engine.query(x, y).altitude) / feet) * step];
      },
      screen: (point) => camera.toScreen(...point),
      note() {
        views();
        start.clear();
        for (let x = 0; x < 128; x++) for (let y = 0; y < 128; y++) if (flat(x, y)) start.set(`${x} ${y}`, [...middle(x, y), engine.query(x, y).altitude]);
      },
      /** The corners that the page works with against those of views that open now. */
      agrees() {
        const used = all();
        views();
        return used === all();
      },
      /** A flat square of `size`, whose outside beyond one side `test` accepts. */
      find(size, test) {
        const accept = eval(`(${test})`);
        for (let x = 6; x < 120 - size; x++)
          for (let y = 6; y < 120 - size; y++) {
            const first = flat(x, y);
            if (!first) continue;
            let good = true;
            for (let dx = 0; dx < size && good; dx++) for (let dy = 0; dy < size && good; dy++) good = flat(x + dx, y + dy) === first;
            if (good && accept(engine, x + size, y + (size >> 1))) return [x + (size >> 1), y + (size >> 1)];
          }
        return null;
      },
    };
    window.lowering.note();
  };

  for (const phone of [false, true])
    for (const zoom of [0.25, 0.5, 1, 2]) {
      state.where = `[${phone ? 'phone' : 'desk'} x${zoom}]`;
      const own = phone
        ? await openPage({ width: 393, height: 852 }, {}, { isMobile: true, hasTouch: true, deviceScaleFactor: 3 })
        : await openPage({ width: 1280, height: 800 });
      const { page } = own;
      if (phone) {
        await page.getByRole('button', { name: '見本の都市で始める' }).tap();
        await page.waitForFunction(() => window.oldcity2k.cities.current);
        await own.run(() => (window.oldcity2k.engine.allowDisasters(false), window.oldcity2k.engine.setSpeed(1)));
        await wait(300);
      } else await sample(own);
      await own.run(helpers);

      const names = { [LEVEL]: '土地', [LOWER]: '土地', [PUMP]: '電気水道', [TOWER]: '電気水道', [POLICE]: '施設' };
      const choose = async (tool) => {
        if (!phone) return own.pick(tool);
        for (const name of ['取消', 'やめる']) {
          await wait(320);
          const button = page.getByRole('button', { name, exact: true });
          if (await button.isVisible()) await button.tap();
        }
        await wait(100);
        await page.getByRole('button', { name: names[tool], exact: true }).tap();
        await wait(260);
        await page.locator(`[data-tool="${tool}"]`).tap();
        await wait(300);
      };
      /** Bring a place of the city to the middle, and give its point on the screen. */
      const aim = async (x, y) => {
        await own.run(
          ([x, y, zoom, step, feet]) => {
            const { camera } = window.oldcity2k;
            const point = window.lowering.at(x, y, step, feet);
            camera.stop();
            camera.zoomAt(zoom, camera.middleX, camera.middleY);
            camera.goTo(...point);
          },
          [x, y, zoom, STEP, FEET],
        );
        await own.still();
        await wait(120);
        return own.run(([x, y, step, feet]) => window.lowering.screen(window.lowering.at(x, y, step, feet)), [x, y, STEP, FEET]);
      };
      /** Use a tool on a tile, or from a tile to another, and give what the screen says. */
      const use = async (tool, [x, y], to) => {
        await choose(tool);
        const from = await aim(x, y);
        if (to) to = await own.run(([x, y, step, feet]) => window.lowering.screen(window.lowering.at(x, y, step, feet)), [...to, STEP, FEET]);
        const before = await own.funds();
        let said = '';
        if (phone) {
          await page.touchscreen.tap(...from);
          await wait(80);
          if (to) await page.touchscreen.tap(...to);
          await own.frames();
          said = (await own.text('#dock')).replace(/\s+/g, ' ');
          const go = page.getByRole('button', { name: '確定', exact: true });
          if ((await go.isVisible()) && (await go.isEnabled())) await go.tap();
        } else {
          await page.mouse.move(...from);
          await own.frames();
          said = (await own.tag())?.text.replace(/\s+/g, ' ') ?? '';
          await page.mouse.down();
          if (to) await page.mouse.move(...to, { steps: 4 });
          await page.mouse.up();
          if (!to) said ||= await own.toast();
        }
        await own.frames();
        // the page takes the changes of the city into the picture a few times in a second
        await wait(300);
        return { said, paid: before - (await own.funds()) };
      };
      const building = ([x, y]) => own.run(([x, y]) => window.oldcity2k.engine.query(x, y).building, [x, y]);
      const reason = (tool, [x, y]) => own.run(([tool, x, y]) => window.oldcity2k.engine.plan(tool, { x, y }, { x, y }, {}).reason, [tool, x, y]);
      const agrees = async (text) => check(await own.run(() => window.lowering.agrees()), `${text}: the tiles for the mouse are those of the picture`);
      const shot = (name) => page.screenshot({ path: `${process.argv[3]}/lowering-${phone ? 'phone' : 'desk'}-${zoom}-${name}.png` });

      for (const [name, size, test] of [
        ['open land', 11, '() => true'],
        ['beside a slope', 5, '(engine, x, y) => engine.plan(49, { x, y }, { x, y }, {}).reason === 3'],
        ['beside water', 3, '(engine, x, y) => engine.plan(49, { x, y }, { x, y }, {}).reason === 4'],
        ['beside a building', 5, '(engine, x, y) => engine.query(x, y).building >= 112'],
        ['beside a road', 5, '(engine, x, y) => engine.query(x, y).building >= 29 && engine.query(x, y).building <= 43'],
      ]) {
        const place = await own.run(([size, test]) => window.lowering.find(size, test), [size, test]);
        if (!place) {
          check(false, `${name}: no place`);
          continue;
        }
        const [x, y] = place;
        const lowered = await use(LOWER, place);
        check(lowered.paid > 0, `${name} (${place}): lowered for $${lowered.paid}`);
        if (name === 'open land') await shot('lowered');
        const pump = await use(PUMP, place);
        const stands = await building(place);
        check(stands === PUMP_BUILDING && pump.paid === 100, `${name}: a pump on the floor: building ${stands}, paid $${pump.paid}, "${pump.said}"`);
        if (name === 'open land') await shot('pump');
        await agrees(name);
        if (name !== 'open land') continue;

        // the 8 tiles around the floor are slopes, and say so
        const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [x + dx, y + dy])).filter(([a, b]) => a !== x || b !== y);
        const reasons = await Promise.all(around.map((tile) => reason(PUMP, tile)));
        check(reasons.every((value) => value === 3), `${name}: the 8 tiles around refuse a pump as slopes: ${reasons}`);
      }

      // another place of open land: lower, and make the floor wider with the level tool
      await own.run(() => window.lowering.note());
      const wide = await own.run((test) => window.lowering.find(15, test), '() => true');
      if (wide) {
        const [x, y] = wide;
        await use(LOWER, wide);
        // from the floor to land that is still up
        const levelled = await use(LEVEL, wide, [x + 6, y + 6]);
        await own.run(() => window.oldcity2k.builder.pick(null));
        check(levelled.paid > 0, `levelled from the floor (${wide}) to 6 tiles away for $${levelled.paid}`);
        await shot('levelled');
        for (const [tool, tile] of [[POLICE, [x + 1, y + 1]], [PUMP, [x + 4, y + 4]], [TOWER, [x + 3.5, y + 0.5]]]) {
          const made = await use(tool, tile);
          const stands = await building(tile.map(Math.floor));
          check(stands >= 112 && made.paid > 0, `tool ${tool} at ${tile} on the wide floor: building ${stands}, paid $${made.paid}, "${made.said}"`);
        }
        await shot('wide');
        await agrees('the wide floor');
        // a second time down reaches the sea level of the sample city
        const again = await own.run(() => window.lowering.find(9, '() => true'));
        if (again) {
          await use(LOWER, again);
          const second = await use(LOWER, again);
          const value = await reason(PUMP, again);
          check(second.paid > 0 && value === 4, `lowered two times (${again}) for $${second.paid}: the floor is water (${value} ${TEXT[value]})`);
          await agrees('two times down');
        }
      }
      await page.context().close();
    }
  await finish();
})();
