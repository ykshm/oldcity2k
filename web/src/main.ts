// The page: loads the engine and the city, then runs one frame after another.
import { Builder } from './builder';
import { Camera } from './camera';
import { CATEGORIES } from './catalog';
import { Cities } from './cities';
import { Clock } from './clock';
import { Dock } from './dock';
import { Engine, Question, Speed, type CityEvent, type Status, type View } from './engine';
import { chooseFile, cityName, exportFile, fileError, readFile } from './files';
import { holdPage, listen } from './input';
import { CityMap, SHEET_PIXELS } from './map';
import { Menu, MENU_KEY } from './menu';
import { Meter } from './meter';
import { NewCity } from './newcity';
import { Overlay } from './overlay';
import { Pictures } from './pictures';
import { applyFont, onFontChange, setting } from './settings';
import { FOUND, SAID, SAMPLE_NAME, SAVING, START } from './texts';
import { choiceList, queryBody, toolCards } from './toolbox';
import { Interface } from './ui';
import { placeName } from './words';

/** A tile is 64 x 32 CSS pixels: large enough for a finger. */
const FIRST_ZOOM = 2;
/** A new city has nothing to look at yet: show more land. */
const NEW_ZOOM = 1;
const SAMPLE = 'generated-128.SC2';
/** Set when the engine stopped: the next visit does not open the city by itself. */
const STOPPED = 'oldcity2k-stopped';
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
/** The first painting after a change to the ground or the underground view. */
const CHANGE_BUDGET = 40;
const NUMBERS_MS = 500;
const LONG_TOAST_MS = 6000;
/** A browser that does not answer about the saved cities must not stop the page. */
const LONGEST_WAIT = 3000;
const [QUERY, CHOICE] = ['query', 'choice'];
const SIZE_NAMES = ['小', '中', '大'];

declare global {
  interface Window {
    /** For the checks in docs/web-port. */
    oldcity2k?: { engine: Engine; builder: Builder; camera: Camera; map: CityMap; meter: Meter; cities: Cities; readonly status: Status };
  }
}

const root = document.documentElement;
const stage = document.querySelector<HTMLCanvasElement>('#map')!;
const cover = document.querySelector<HTMLCanvasElement>('#overlay')!;
const progress = document.querySelector<HTMLElement>('#load')!;

async function file(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
}

/** Let the browser show the page between long calls. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

/** The engine cannot go on: only a new page helps. */
let stopped = false;
function fail(error: unknown): void {
  console.error(error);
  stopped = true;
  root.dataset.state = 'failed';
  document.querySelector('#failure-text')!.textContent = error instanceof Error ? error.message : String(error);
  try {
    if (error instanceof Error && error.cause) localStorage.setItem(STOPPED, '1');
  } catch {
    // the next visit opens the city again
  }
}

/** The engine did not go on in the visit before. This also forgets it. */
function stoppedBefore(): boolean {
  try {
    const known = localStorage.getItem(STOPPED) !== null;
    localStorage.removeItem(STOPPED);
    return known;
  } catch {
    return false;
  }
}

async function start(): Promise<void> {
  const meter = new Meter();
  let done = 0;
  const step = async <T>(name: string, run: () => T | Promise<T>): Promise<T> => {
    await breathe();
    const begin = performance.now();
    const result = await run();
    meter.loading.push([name, performance.now() - begin]);
    progress.style.setProperty('--p', String(++done / 5));
    return result;
  };

  meter.loading.push(['ページ', performance.now()]);
  const [engine, graphics] = await step('取得', () => Promise.all([Engine.load('sc2k_web.wasm'), file('graphics.bin')]));
  await step('絵の展開', () => engine.decodeGraphics(graphics));
  await step('絵の縮小', () => engine.deriveGraphics());
  const app = run(engine, meter);
  await step('都市', () => app.begin());
  await step('最初の絵', () => app.show());
  root.dataset.state = 'ready';
}

/** The parts of the page, and what connects them. */
function run(engine: Engine, meter: Meter): { begin(): Promise<void>; show(): void } {
  const camera = new Camera();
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
  const pictures = new Pictures(engine);
  const builder = new Builder(
    engine,
    camera,
    meter,
    {
      changed: () => ui.showTool(builder.tool),
      built: () => {
        clock.refresh();
        cities.request();
        // show it in the next frame
        [pending, syncedAt] = [true, -SYNC_MS];
      },
      say: (text) => ui.toast(text),
      showUnderground: (underground) => {
        map.showUnderground(underground);
        ui.showLayer(underground);
        changedView = true;
      },
    },
  );
  const overlay = new Overlay(cover, camera, builder, pictures.sprite);
  const choose = (): void => {
    const { plan } = builder;
    if (!plan || plan.question === 0) return;
    const { title, body } = choiceList(plan, clock.status.funds, (answer) => {
      builder.answer(answer);
      // a bridge can lead to the edge of the map, which asks again
      if (builder.plan?.question) choose();
      else ui.closeSheet();
    });
    ui.openSheet(CHOICE, title, body);
  };
  const ask = (x: number, y: number): void => {
    const tile = engine.tileAt(...camera.toCity(x, y));
    if (!tile) return;
    const query = engine.query(tile.x, tile.y);
    ui.openSheet(QUERY, placeName(query), queryBody(query, pictures));
    overlay.ask(engine.tileCorners(tile.x, tile.y));
  };
  const ui = new Interface({
    setSpeed: (speed) => {
      clock.setSpeed(speed);
      // the player may be about to go
      if (speed === Speed.pause) saveNow();
    },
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
      overlay.resize();
    },
    covered: (free, blocks) => builder.handles.place(free, blocks),
    cards: (category) =>
      toolCards(
        CATEGORIES[category]!,
        engine.tools(),
        builder.tool,
        pictures,
        (tool) => {
          ui.closeSheet();
          builder.pick(tool);
        },
        (text) => ui.toast(text),
      ),
    showUnderground: (underground) => builder.showUnderground(underground),
    sheetClosed: (key) => key === QUERY && overlay.ask(null),
    menu: () => (ui.sheetOpen === MENU_KEY ? ui.closeSheet() : menu.open()),
  });
  const dock = new Dock(builder, pictures, {
    confirm: () => builder.confirm(),
    cancel: () => {
      ui.closeSheet();
      builder.cancel();
    },
    leaveTool: () => builder.pick(null),
    choose,
  });
  listen(stage, camera, {
    // the next query replaces the one that shows
    touched: () => ui.sheetOpen === QUERY || !ui.fold(),
    grab: (x, y) => builder.grab(x, y),
    pull: (x, y) => builder.pull(x, y),
    drop: (moved, x, y) => builder.drop(moved, x, y),
    tap: (x, y) => (builder.tool ? builder.tap(x, y) : ask(x, y)),
    panned: () => ui.fold(),
  });

  // ---- the cities ----

  /** Every event of the city arrives here, once for each frame. */
  const happened = (event: CityEvent): void => {
    if (event.kind === 'month' || event.kind === 'disasterStart' || event.kind === 'disasterEnd') cities.request();
    // the news, notices and sounds have no place on the page yet
  };

  const cities = new Cities(engine, {
    opened: (place, fresh) => {
      builder.pick(null);
      ui.closeSheet();
      told.clear();
      ([0, 1, 2] as View[]).forEach((view) => engine.openView(view));
      map.enter();
      clock.refresh();
      const far = clock.status.edge - 1;
      camera.enter([[0, 0], [far, 0], [far, far], [0, far]].flatMap(([x, y]) => engine.tileCorners(x!, y!)));
      if (place) {
        camera.zoomAt(place.zoom, 0, 0);
        camera.goTo(place.x, place.y);
      } else {
        const center = fresh ? dryLand(engine) : engine.cityCenter();
        const [top, , bottom] = engine.tileCorners(center.x, center.y);
        camera.zoomAt(fresh ? NEW_ZOOM : FIRST_ZOOM, 0, 0);
        camera.goTo(top![0], (top![1] + bottom![1]) / 2);
      }
      phase = 0;
      firstPicture();
      founding.hide();
      if (cities.current) menu.hideStart();
    },
    place: () => ({ x: camera.x, y: camera.y, zoom: camera.zoom }),
    saveFailed: (full) => ui.toast(full ? SAVING.full : SAVING.failed, LONG_TOAST_MS),
  });

  /** Something that takes the place of the open city. A city that could not be saved is asked about first. */
  const leave = async (go: () => Promise<void> | void): Promise<void> => {
    if (await cities.save()) await go();
    else menu.confirm(SAVING.leaveTitle, SAVING.leave, SAVING.goOn, () => void Promise.resolve(go()).catch(trouble));
  };
  /** An error with a cause is a trap: the engine is gone. */
  const trouble = (error: unknown): void => {
    if (error instanceof Error && error.cause) fail(error);
    else {
      console.warn(error);
      ui.toast(SAID.broken);
    }
  };
  /** The sample city, behind the first screen or to play. */
  const loadSample = (): Promise<ArrayBuffer> => (sampleFile ??= file(SAMPLE).catch((error: unknown) => {
    sampleFile = null;
    throw error;
  }));
  let sampleFile: Promise<ArrayBuffer> | null = null;
  const showStart = async (message = ''): Promise<void> => {
    cities.backdrop(await loadSample());
    await menu.showStart(message);
  };

  const openSaved = async (id: string): Promise<void> => {
    const record = await cities.store.get(id).catch(() => undefined);
    if (!record) return ui.toast(SAID.broken);
    await leave(() => {
      const whole = cities.open(record);
      ui.toast(whole ? SAID.opened(record.name) : SAID.plain);
    });
  };

  const openFile = (chosen: File): void => {
    void (async () => {
      let bytes: ArrayBuffer;
      try {
        bytes = await readFile(chosen);
        engine.summary(bytes);
        await cities.try(bytes);
      } catch (error) {
        menu.refused(fileError(error));
        return;
      }
      await leave(async () => {
        await cities.begin(bytes, cityName(chosen));
        ui.toast(SAID.imported(cities.current!.name));
      });
    })().catch(trouble);
  };

  const menu: Menu = new Menu(ui, cities, {
    facts: () => clock.status,
    create: () => {
      ui.closeSheet();
      founding.show();
    },
    sample: () => {
      loadSample()
        .then((bytes) => cities.begin(bytes, SAMPLE_NAME, Speed.llama))
        .catch((error: unknown) => (error instanceof Error && error.cause ? fail(error) : ui.toast(SAID.noSample)));
    },
    open: (id) => void openSaved(id).catch(trouble),
    copy: (id) => cities.copy(id).then((name) => ui.toast(SAID.copied(name)), () => ui.toast(SAVING.failed)),
    remove: async (id) => {
      const own = id === cities.current?.id;
      const [name, next] = await cities.store.list().then(
        (list) => [list.find((city) => city.id === id)?.name ?? '', list.find((city) => city.id !== id)] as const,
        () => ['', undefined] as const,
      );
      try {
        await cities.remove(id);
        if (own && next) cities.open(next);
        else if (own) await showStart();
      } catch (error) {
        trouble(error);
        if (!stopped && !cities.current) await showStart().catch(fail);
        return;
      }
      if (menu.starting && (await cities.store.list().catch(() => [])).length === 0) {
        ui.closeSheet();
        // it offered the saved cities before
        await menu.showStart();
      } else await menu.list();
      ui.toast(SAID.removed(name));
    },
    exportFile: () => {
      if (clock.status.disaster) return ui.toast(SAID.disaster);
      exportFile(engine.saveCity(), cities.current!.name).then(
        (done) => done && ui.toast(SAID.exported),
        () => ui.toast(SAID.exportFailed),
      );
    },
    importFile: () => chooseFile(openFile),
  });

  const founding: NewCity = new NewCity(engine, {
    begin: (values) =>
      void leave(() => cities.found(values)).catch(trouble),
    leave: () => {
      founding.hide();
      engine.cancelTerrain();
    },
    failed: (error) => {
      if (error instanceof Error && error.cause) fail(error);
      else ui.toast(FOUND.failed);
    },
  });

  // ---- the frames ----

  onFontChange(() => {
    dock.refit();
    overlay.refresh();
    ui.measure();
  });
  if (setting('font') === 'pixel') applyFont();

  let numbersAt = 0;
  let last = 0;
  let syncedAt = 0;
  let usual = 0;
  let pending = false;
  let changedView = false;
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
    if (stopped) return;
    request = requestAnimationFrame(frame);
    // the new city covers the map, and its pictures need the time
    if (founding.open) {
      last = 0;
      return;
    }

    try {
      const begin = performance.now();
      const interval = last ? now - last : 0;
      const delta = Math.min(Math.max(interval, 0), LONGEST_FRAME);
      last = now;
      usual += (delta - usual) / 16;
      camera.tick(delta);
      builder.tick(delta, now);
      if (clock.advance(delta, now)) pending = true;
      engine.events().forEach(happened);
      // no month ends during a disaster
      if (pending && clock.status.disaster) cities.request();
      cities.tick(now);
      if (clock.running) phase += delta / 100;
      map.chooseView(Math.floor(phase));

      const synced = pending && now - syncedAt >= SYNC_MS;
      if (synced) {
        pending = false;
        syncedAt = now;
        map.sync(Math.floor(phase));
      }

      // a cell must fit in the frame, except that a frame without a sync always paints one
      map.paint(begin + (changedView ? CHANGE_BUDGET : FRAME_BUDGET), synced ? 0 : LEAST_CELLS, camera.moving && usual > SLOW_FRAME);
      changedView = false;
      map.draw();
      ui.update(clock.status);
      builder.fundsChanged(clock.status.funds);
      dock.update(clock.status.funds);
      overlay.draw();
      if (interval) meter.frame(interval, performance.now() - begin);
      showNumbers(now);
    } catch (error) {
      // after a panic the engine cannot go on
      cancelAnimationFrame(request);
      fail(error);
    }
  };

  /** The page may never come back. */
  const saveNow = (): void => {
    if (!stopped) void cities.save();
  };
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(request);
    if (document.hidden) return saveNow();
    last = 0;
    map.refresh();
    request = requestAnimationFrame(frame);
  });

  window.oldcity2k = {
    engine,
    builder,
    camera,
    map,
    meter,
    cities,
    get status() {
      return clock.status;
    },
  };
  const firstPicture = (): void => {
    map.chooseView(0);
    map.paint(performance.now() + 400, LEAST_CELLS);
    map.draw();
    ui.update(clock.status);
  };

  return {
    /** Open the city that was played last, or show the first screen. */
    begin: async () => {
      const known = stoppedBefore();
      const waited = new Promise<null>((resolve) => setTimeout(() => resolve(null), LONGEST_WAIT));
      const record = known ? null : await Promise.race([cities.store.last().catch(() => null), waited]);
      if (record) {
        try {
          if (!cities.open(record)) ui.toast(SAID.plain);
          return;
        } catch (error) {
          if (error instanceof Error && error.cause) throw error;
        }
      }
      await showStart(known ? START.stopped : record ? SAID.broken : '');
    },
    show: () => {
      firstPicture();
      if (!document.hidden) request = requestAnimationFrame(frame);
    },
  };
}

/** The land nearest to the middle of the map. */
function dryLand(engine: Engine): { x: number; y: number } {
  const middle = engine.status().edge / 2;
  for (let away = 0; away < middle; away += 2) {
    for (let turn = 0; turn < 8; turn++) {
      const [x, y] = [Math.cos, Math.sin].map((part) => middle + Math.round(away * part((turn * Math.PI) / 4))) as [number, number];
      if (engine.query(x, y).ground === 1) return { x, y };
    }
  }
  return { x: middle, y: middle };
}

holdPage();
document.querySelector('#failure-reload')!.addEventListener('click', () => location.reload());
start().catch(fail);
