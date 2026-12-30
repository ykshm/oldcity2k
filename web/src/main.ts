// The page: loads the engine and the city, then runs one frame after another.
import { Camera } from './camera';
import { Clock } from './clock';
import { Engine, Question, Speed, type Status, type View } from './engine';
import { holdPage, listen } from './input';
import { CityMap, SHEET_PIXELS } from './map';
import { Meter } from './meter';
import { Interface } from './ui';

/** A tile is 64 x 32 CSS pixels: large enough for a finger. */
const FIRST_ZOOM = 2;
/** A page that was hidden must not run its missed time at once. */
const LONGEST_FRAME = 100;
/** The city changes on the screen at most this often. The things that move do so every 200 ms too. */
const SYNC_MS = 200;
/** The time for the calculation and the painting of a frame, of the 16.7 ms that it has. */
const FRAME_BUDGET = 9;
/** Paint this many cells even in a late frame, so that the map always goes on. */
const LEAST_CELLS = 1;
/** With a longer usual frame, old cells wait until the finger leaves the map. */
const SLOW_FRAME = 20;
const NUMBERS_MS = 500;
const SIZE_NAMES = ['小', '中', '大'];

declare global {
  interface Window {
    /** For the checks in docs/web-port/stage2. */
    oldcity2k?: { camera: Camera; map: CityMap; meter: Meter; readonly status: Status };
  }
}

const root = document.documentElement;
const stage = document.querySelector<HTMLCanvasElement>('#map')!;
const progress = document.querySelector<HTMLElement>('#load')!;

async function file(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
}

/** Let the browser show the page between long calls. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

function fail(error: unknown): void {
  console.error(error);
  root.dataset.state = 'failed';
  document.querySelector('#failure-text')!.textContent = error instanceof Error ? error.message : String(error);
}

async function start(): Promise<void> {
  const meter = new Meter();
  let done = 0;
  const step = async <T>(name: string, run: () => T | Promise<T>): Promise<T> => {
    await breathe();
    const begin = performance.now();
    const result = await run();
    meter.loading.push([name, performance.now() - begin]);
    progress.style.setProperty('--p', String(++done / 6));
    return result;
  };

  meter.loading.push(['ページ', performance.now()]);
  const [engine, graphics, city] = await step('取得', () =>
    Promise.all([Engine.load('sc2k_web.wasm'), file('graphics.bin'), file('generated-128.SC2')]),
  );
  await step('絵の展開', () => engine.decodeGraphics(graphics));
  await step('絵の縮小', () => engine.deriveGraphics());
  await step('都市', () => {
    engine.openCity(city, Date.now());
    engine.setSpeed(Speed.llama);
  });
  await step('描画の準備', () => ([0, 1, 2] as View[]).forEach((view) => engine.openView(view)));
  await step('最初の絵', () => run(engine, meter));
  root.dataset.state = 'ready';
}

function run(engine: Engine, meter: Meter): void {
  const { edge } = engine.status();
  const [near, far] = [0, edge - 1];
  const corners = [
    [near, near],
    [far, near],
    [far, far],
    [near, far],
  ].flatMap(([x, y]) => engine.tileCorners(x!, y!));
  const camera = new Camera(corners);
  camera.zoom = FIRST_ZOOM;
  const center = engine.cityCenter();
  const [top, , bottom] = engine.tileCorners(center.x, center.y);
  camera.goTo(top![0], (top![1] + bottom![1]) / 2);
  const map = new CityMap(stage, engine, camera, meter);

  const told = new Set<number>();
  const clock = new Clock(engine, meter, (question) => {
    // the budget comes each year; say it once
    if (told.has(question)) return;
    told.add(question);
    if (question === Question.annualBudget) ui.toast('予算は、今の割合のまま毎年続けます');
    if (question === Question.militaryOffer) ui.toast('軍の基地の提案は、見送りました');
    if (question === Question.end) ui.toast('この都市は、ここで終わりです');
  });
  const ui = new Interface({
    setSpeed: (speed) => clock.setSpeed(speed),
    zoom: (direction) => {
      if (!camera.step(direction)) ui.toast(direction > 0 ? 'これより大きくできません' : 'これより小さくできません');
    },
    resetMeter: () => {
      meter.reset();
      numbersAt = 0;
    },
    measured: (covered) => {
      camera.resize(stage.clientWidth, stage.clientHeight, window.devicePixelRatio || 1, covered);
      map.resize();
    },
  });
  listen(stage, camera, () => ui.mapTouched());

  let numbersAt = 0;
  let last = 0;
  let syncedAt = 0;
  let usual = 0;
  let pending = false;
  /** Tenths of a second of city time, for the marks of a disaster. */
  let phase = 0;
  let request = 0;

  const showNumbers = (now: number): void => {
    if (!ui.meterShown || now - numbersAt < NUMBERS_MS) return;
    numbersAt = now;
    ui.showNumbers(
      meter.rows({
        memory: engine.memoryBytes,
        sheets: map.sheetCount,
        sheetPixels: SHEET_PIXELS,
        screen: `${camera.width}×${camera.height} 密度 ${camera.density}`,
        zoom: `${camera.zoom.toFixed(2)} 絵は${SIZE_NAMES[map.view]}`,
      }),
    );
  };

  const frame = (now: number): void => {
    request = requestAnimationFrame(frame);

    try {
      const begin = performance.now();
      const interval = last ? now - last : 0;
      const delta = Math.min(Math.max(interval, 0), LONGEST_FRAME);
      last = now;
      usual += (delta - usual) / 16;
      camera.tick(delta);
      if (clock.advance(delta, now)) pending = true;
      if (clock.running) phase += delta / 100;
      map.chooseView(Math.floor(phase));

      const synced = pending && now - syncedAt >= SYNC_MS;
      if (synced) {
        pending = false;
        syncedAt = now;
        map.sync(Math.floor(phase));
      }

      // a cell must fit in the frame, except that a frame without a sync always paints one
      map.paint(begin + FRAME_BUDGET, synced ? 0 : LEAST_CELLS, camera.moving && usual > SLOW_FRAME);
      map.draw();
      ui.update(clock.status);
      if (interval) meter.frame(interval, performance.now() - begin);
      showNumbers(now);
    } catch (error) {
      // after a panic the engine cannot go on
      cancelAnimationFrame(request);
      fail(error);
    }
  };

  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(request);
    if (document.hidden) return;
    last = 0;
    map.refresh();
    request = requestAnimationFrame(frame);
  });

  window.oldcity2k = {
    camera,
    map,
    meter,
    get status() {
      return clock.status;
    },
  };
  // the first picture is whole before the loading screen goes
  map.chooseView(0);
  map.paint(performance.now() + 400, LEAST_CELLS);
  map.draw();
  ui.update(clock.status);
  if (!document.hidden) request = requestAnimationFrame(frame);
}

holdPage();
document.querySelector('#failure-reload')!.addEventListener('click', () => location.reload());
start().catch(fail);
