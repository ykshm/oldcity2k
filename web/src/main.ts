// The page: loads the engine and the city, then runs one frame after another.
import { Animation } from './animation';
import { Builder } from './builder';
import { Camera } from './camera';
import { CATEGORIES, cardOf, Known, signTool } from './catalog';
import { Cities } from './cities';
import { Clock } from './clock';
import { Desk } from './desk';
import { TUNNEL } from './desk-texts';
import { Alert } from './disasters';
import { Dock } from './dock';
import { EffectType, Engine, Speed, turnedPlace, type CityEvent, type Place, type Status, type Tool, type View } from './engine';
import { chooseFile, cityName, exportFile, fileError, readFile } from './files';
import { guardPresses, hold } from './guard';
import { Info } from './info';
import { QUESTIONS, UNIT } from './info-texts';
import { toolHelp } from './help';
import { holdPage, listen } from './input';
import { TerrainEditor } from './landscape';
import { CityMap, SHEET_PIXELS } from './map';
import { Menu, MENU_KEY } from './menu';
import { Meter } from './meter';
import { type Form, NAMES_KEY, teamForm, textForm } from './names';
import { NewCity } from './newcity';
import { Mouse } from './mouse';
import { News, PROTEST } from './news';
import { Overlay } from './overlay';
import { Pictures } from './pictures';
import { Queries, queryParts, readQuery } from './queries';
import { openQuestion } from './questions';
import { chooseScreen, followScreen, isDesk, onScreenChange } from './screen';
import { applyFont, change, onFontChange, setting, type Screen } from './settings';
import { Shake } from './shake';
import { Signs } from './signs';
import { Heard, Sound } from './sound';
import { FOUND, NAMES, SAID, SAMPLE_NAME, SAVING, START } from './texts';
import { choiceList, landUseBody, toolCards, tunnelBody } from './toolbox';
import { INFO, Interface } from './ui';
import { Views } from './views';
import { Windows } from './windows';
import { LAND_PAGE, reasonText } from './words';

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
/** The time of the moving pictures in a frame, and when the frame must end for more than one of them. */
const ANIMATION_BUDGET = 3;
const LATEST = 12;
const NUMBERS_MS = 500;
const LONG_TOAST_MS = 6000;
/** A browser that does not answer about the saved cities must not stop the page. */
const LONGEST_WAIT = 3000;
/** The map shows the frame around a place this long. */
const FRAME_MS = 5000;
const [QUERY, CHOICE] = ['query', 'choice'];
const SIZE_NAMES = ['小', '中', '大'];

declare global {
  interface Window {
    /** For the checks in docs/web-port. */
    oldcity2k?: { engine: Engine; builder: Builder; camera: Camera; map: CityMap; meter: Meter; cities: Cities; news: News; sound: Sound; signs: Signs; animation: Animation; editor: TerrainEditor; desk: Desk; readonly status: Status };
  }
}

const root = document.documentElement;
const stage = document.querySelector<HTMLCanvasElement>('#map')!;
const cover = document.querySelector<HTMLCanvasElement>('#overlay')!;
const progress = document.querySelector<HTMLElement>('#load')!;
const sound = new Sound(setting('sound'));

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
  sound.stop();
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

  const signs = new Signs(engine, camera);
  map.over = (context) => signs.draw(context);
  const animation = new Animation(engine, setting('animation'));
  const clock = new Clock(engine, meter);
  const shake = new Shake();
  const pictures = new Pictures(engine);
  /** Something else than the time changed the city. */
  const changedCity = (): void => {
    clock.refresh();
    cities.request();
    info.changed();
    // show it in the next frame
    [pending, syncedAt] = [true, -SYNC_MS];
  };
  const builder = new Builder(
    engine,
    camera,
    meter,
    {
      changed: () => ui.showTool(builder.tool),
      built: () => changedCity(),
      heard: (sounds, { tool }) => {
        // the desktop version plays the tractor while the bulldozer selects tiles
        if (tool === Known.demolish && sounds[0] !== Heard.error) sound.play([Heard.tractor]);
        sound.play(sounds);
      },
      say: (text) => ui.toast(text),
      noticed: (notice, place) => {
        if (notice === PROTEST) news.protest(place);
      },
      placed: (_, place) => {
        if (engine.stadium(place.x, place.y)?.waits) nameTeam(place);
      },
      sign: (place) => writeSign(place),
      send: (unit, { x, y }) => {
        const { reason, sounds } = engine.sendUnit(unit, x, y);
        ui.toast(reason ? (UNIT.refused[reason] ?? UNIT.otherwise) : UNIT.sent(cardOf(-1 - unit).name));
        if (reason) return false;
        sound.play(sounds);
        changedCity();
        alert.read();
        return true;
      },
      showUnderground: (underground) => {
        map.showUnderground(underground);
        ui.showLayer(underground);
        views.showLayer(underground);
        changedView = true;
      },
      asks: () => (builder.plan?.question ? choose() : askTunnel()),
    },
  );
  const overlay = new Overlay(cover, camera, builder, pictures.sprite, (x, y) => engine.tileCorners(x, y));
  /** The player gave an answer: the closing of its window takes nothing back. */
  let answering = false;
  const answered = (): void => {
    answering = true;
    ui.closeSheet();
    answering = false;
    builder.accept();
  };
  const askTunnel = (): void => {
    const { body, foot } = tunnelBody(builder.plan!, answered, () => ui.closeSheet());
    ui.openSheet(CHOICE, TUNNEL.title, body, { foot });
    ui.placeSheet();
  };
  const choose = (): void => {
    const { plan } = builder;
    if (!plan || plan.question === 0) return;
    const { title, body } = choiceList(plan, clock.status.funds, (answer) => {
      builder.answer(answer);
      // a bridge can lead to the edge of the map, which asks again
      if (builder.plan?.question) choose();
      else if (isDesk()) answered();
      else ui.closeSheet();
    });
    ui.openSheet(CHOICE, title, body);
    ui.placeSheet();
  };
  /** The tile with a frame around it. */
  let framed: Place | null = null;
  const frameTile = (place: Place | null): void => {
    framed = place;
    overlay.ask(place && engine.tileCorners(place.x, place.y));
  };
  const windows: Windows = new Windows(
    () => ui.closeBoard(),
    // the frame goes with the front one
    () => frameTile(queries.front),
  );
  const queries: Queries = new Queries(engine, pictures, windows, { rename: (place) => nameFacility(place), team: (place) => nameTeam(place) });
  /** What is on a tile. */
  const showQuery = (place: Place, silent = false): void => {
    const facts = readQuery(engine, place);
    if (!silent) sound.play(facts.query.sounds);
    if (isDesk()) {
      const [x, y] = middleOf(place);
      return queries.open(place, camera.toScreen(x, y));
    }
    // the frame knows where the tile is after a turn
    const { title, body, aside, foot } = queryParts(facts, pictures, { rename: () => framed && nameFacility(framed), team: () => framed && nameTeam(framed), landUse: () => showLandUse() });
    ui.openSheet(QUERY, title, body, { aside, foot });
    frameTile(place);
  };
  /** The table of the city hall. It keeps the key of the query, so that the frame stays around the hall. */
  const showLandUse = (): void => {
    ui.openSheet(QUERY, LAND_PAGE.title, landUseBody(engine.landUse()), { back: () => framed && showQuery(framed, true), roomy: true });
  };
  const ask = (x: number, y: number): void => {
    if (clock.status.question) return;
    const tile = engine.tileAt(...camera.toCity(x, y));
    if (tile) showQuery(tile);
  };

  // ---- the texts of the player ----

  const showForm = ({ title, body, foot, begin }: Form): void => {
    ui.openSheet(NAMES_KEY, title, body, { foot, typing: true });
    begin();
  };
  /** The city has another text: show it, and save it. */
  const written = (said = ''): void => {
    if (signs.read()) map.refresh();
    changedCity();
    ui.toast(said);
  };
  const writeSign = (place: Place): void => {
    const { text } = engine.signAt(place.x, place.y);
    const save = (next: string, said: string): void => {
      ui.closeSheet();
      const reason = engine.setSign(place.x, place.y, next);
      // after a refusal the place of the sign can still move
      if (reason === 0) builder.cancel();
      written(reason ? reasonText(reason, signTool.tool) : said);
    };
    showForm(
      textForm({
        title: cardOf(signTool.tool).name,
        label: NAMES.sign,
        value: text,
        save: (next) => save(next, text ? NAMES.rewritten : NAMES.placed),
        cancel: () => ui.closeSheet(),
        ...(text && { remove: { label: NAMES.removeSign, run: () => save('', NAMES.signRemoved) } }),
      }),
    );
  };
  const nameFacility = (place: Place): void => {
    const known = engine.facilityName(place.x, place.y);
    if (!known) return ui.toast(NAMES.gone);
    // the window of the query stays open below the form
    const back = (): void => (isDesk() ? ui.closeSheet() : showQuery(place, true));
    showForm(
      textForm({
        title: NAMES.rename,
        label: NAMES.name,
        value: known.text,
        note: NAMES.first,
        empty: true,
        save: (next) => {
          const done = engine.nameFacility(place.x, place.y, next);
          back();
          // the query shows the new name
          written(done ? '' : NAMES.gone);
        },
        cancel: back,
      }),
    );
  };
  const nameTeam = (place: Place): void => {
    const stadium = engine.stadium(place.x, place.y);
    if (!stadium) return ui.toast(NAMES.gone);
    const save = (team: number, name: string): void => {
      const done = engine.setTeam(place.x, place.y, team, name);
      ui.closeSheet();
      written(done ? NAMES.teamSet : NAMES.teamFailed);
    };
    showForm(teamForm(stadium, save, () => ui.closeSheet()));
  };
  const moveTo = (corners: [number, number][]): void => camera.goTo(corners[0]![0], (corners[0]![1] + corners[2]![1]) / 2);
  /** Move the map to a tile, and put a frame around it for a while. */
  const look = (x: number, y: number): void => {
    // a window beside the map can stay
    if (!isDesk()) ui.closeSheet();
    camera.stop();
    if (camera.zoom < NEW_ZOOM) camera.zoomAt(NEW_ZOOM, camera.middleX, camera.middleY);
    const place = { x, y };
    moveTo(engine.tileCorners(x, y));
    frameTile(place);
    setTimeout(() => framed === place && frameTile(queries.front), FRAME_MS);
  };

  // ---- the turn of the map ----

  const landCorners = (): [number, number][] => {
    const far = clock.status.edge - 1;
    return [[0, 0], [far, 0], [far, far], [0, far]].flatMap(([x, y]) => engine.tileCorners(x!, y!));
  };
  const middleOf = ({ x, y }: Place): [number, number] => {
    const corners = engine.tileCorners(x, y);
    return [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis]! / 4, 0)) as [number, number];
  };
  /** The tile in the middle of the screen, or beside the land the nearest one on the way to its middle. */
  const middleTile = (): Place => {
    const [x, y] = camera.landMiddle;
    for (let part = 0; part < 1; part += 0.02) {
      const tile = engine.tileAt(camera.x + (x - camera.x) * part, camera.y + (y - camera.y) * part);
      if (tile) return tile;
    }
    return engine.cityCenter();
  };
  /** The tile that the last turn put in the middle. A hill can hide it, so that `tileAt` finds another one. */
  let turned: { tile: Place; x: number; y: number } | null = null;
  const turn = (counterClockwise: boolean): void => {
    // a finger holds the map or a handle
    if (builder.busy || camera.held) return;
    camera.finish();
    const { edge } = clock.status;
    const place = (before: Place): Place => turnedPlace(before, edge, counterClockwise);
    const middle = turned && turned.x === camera.x && turned.y === camera.y ? turned.tile : middleTile();
    const [beforeX, beforeY] = middleOf(middle);
    const away = [camera.x - beforeX, camera.y - beforeY] as const;

    engine.turn(counterClockwise);
    camera.land(landCorners());
    const tile = place(middle);
    const [x, y] = middleOf(tile);
    camera.goTo(x + away[0], y + away[1]);
    turned = { tile, x: camera.x, y: camera.y };

    // nothing of the old direction stays
    map.forget();
    signs.read();
    const front = queries.front;
    queries.turned(place);
    if (framed && framed !== front) Object.assign(framed, place(framed));
    frameTile(framed);
    builder.turned(place);
    if (ui.sheetOpen === CHOICE) ui.closeSheet();
    if (!editor.open) {
      news.turned(place);
      alert.turned(place);
    }
    changedCity();
    info.month();
    windows.refresh();
  };
  const useTool = (tool: Tool): void => {
    ui.closeSheet();
    builder.pick(tool);
  };
  let screen = '';
  const ui = new Interface({
    setSpeed: (speed) => {
      if (clock.status.ended && speed !== Speed.pause) return ui.toast(QUESTIONS.ended);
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
      const size = [stage.clientWidth, stage.clientHeight, window.devicePixelRatio || 1] as const;
      if (screen === size.join()) return camera.cover(covered);
      screen = size.join();
      camera.resize(...size, covered);
      map.resize();
      overlay.resize();
    },
    covered: (free, blocks) => builder.handles.place(free, blocks),
    cards: (category) =>
      toolCards(CATEGORIES[category]!, [...engine.tools(), signTool], builder.tool, pictures, useTool, (text) => ui.toast(text), (tool) => ui.openBoard(toolHelp(tool, () => useTool(tool)))),
    showUnderground: (underground) => builder.showUnderground(underground),
    info: () => info.open(),
    budget: () => info.page('budget'),
    sheetClosed: (key) => {
      if (key === QUERY) frameTile(null);
      // the window of a mouse's plan went without an answer
      if ((key === CHOICE || key === NAMES_KEY) && builder.waits && !answering) builder.cancel();
    },
    menu: () => (ui.sheetOpen === MENU_KEY ? ui.closeSheet() : menu.open()),
    turn,
  });
  const views = new Views(engine, {
    changed: () => {
      signs.shown = setting('signs');
      map.refresh();
      [pending, syncedAt, changedView] = [true, -SYNC_MS, true];
      // without its water the ground lies lower
      if (framed) frameTile(framed);
      builder.again();
    },
    opens: () => !ui.beside && ui.fold(),
  });
  signs.shown = setting('signs');
  const dock = new Dock(builder, pictures, (x, y) => engine.signAt(x, y).text, {
    // the button of a sign opens the sheet that is open then
    confirm: () => ui.typing || builder.confirm(),
    cancel: () => {
      ui.closeSheet();
      builder.cancel();
    },
    leaveTool: () => builder.pick(null),
    choose,
  });
  const alert = new Alert(engine, { look, pick: (tool) => builder.pick(tool), say: (text) => ui.toast(text), changed: changedCity });
  const news: News = new News(engine, ui, {
    status: () => clock.status,
    look,
    busy: () => builder.busy || menu.starting,
    changed: () => cities.request(),
  });
  const info: Info = new Info(ui, windows, {
    engine,
    news,
    status: () => clock.status,
    changed: () => {
      changedCity();
      news.remember();
    },
    look,
    center: () => engine.tileAt(camera.x, camera.y) ?? engine.cityCenter(),
    view: () => ({ x: camera.x, y: camera.y, width: camera.width / camera.zoom, height: camera.shownHeight / camera.zoom }),
    move: (x, y) => {
      camera.stop();
      moveTo(engine.tileCorners(x, y));
    },
    play: (sounds) => sound.play(sounds),
  });
  /** The question that stops the time, as soon as nothing else is open. */
  const showQuestion = (): void => {
    if (!clock.status.question || (ui.sheetOpen && !ui.beside && !(isDesk() && ui.isPage)) || builder.busy || menu.starting) return;
    openQuestion(engine, info.place(true), {
      status: () => clock.status,
      answered: () => {
        ui.closeSheet();
        changedCity();
      },
      menu: () => menu.open(),
    });
    // it comes by itself, perhaps under a finger on its way to the map or the dock
    hold(document.querySelector('#sheet')!);
  };
  listen(stage, camera, {
    // the next query replaces the one that shows
    touched: () => {
      // a finger on the map only puts the keyboard away: the text stays
      if (ui.typing) (document.activeElement as HTMLElement | null)?.blur();
      if (views.close()) return false;
      return !ui.typing && (ui.sheetOpen === QUERY || ui.beside || !ui.fold());
    },
    // on the screen for a mouse a finger does what its left button does
    grab: (x, y) => (desk.on ? !desk.mode && builder.press(x, y) : builder.grab(x, y)),
    pull: (x, y) => (desk.on ? desk.hover([x, y]) : builder.pull(x, y)),
    drop: (moved, x, y) => {
      if (!desk.on) return builder.drop(moved, x, y);
      builder.release(x, y);
      desk.hover(null);
    },
    interrupted: (x, y) => {
      if (!desk.on) return builder.drop(true, x, y);
      builder.abort();
      desk.hover(null);
    },
    onlyFingers: () => desk.on,
    tap: (x, y) => {
      if (desk.on) return desk.click(x, y, false);
      // the first tap only closes a sheet beside the map
      if (ui.beside) ui.fold();
      else if (builder.tool) builder.tap(x, y);
      else ask(x, y);
    },
    panned: () => !ui.beside && !ui.typing && ui.fold(),
  });

  // ---- the cities ----

  /** Every event of the city arrives here, once for each frame. */
  const happened = (event: CityEvent): void => {
    if (event.kind === 'month' || event.kind === 'disasterStart' || event.kind === 'disasterEnd' || event.kind === 'question') cities.request();
    if (event.kind === 'month') info.month();
    // no moving object shows underground
    if (event.kind === 'sound') sound.happened(event, builder.underground ? null : map.view);
    if (event.kind === 'effect') {
      if (event.type === EffectType.earthquake) {
        sound.rumble();
        shake.start();
      }
      // the building goes when its dust comes
      else [pending, syncedAt] = [true, -SYNC_MS];
    }
    if (event.kind === 'gameOver') sound.play([event.sound]);
  };

  const cities = new Cities(engine, {
    opened: (place, fresh, entries) => {
      editor.end();
      sound.endLoop();
      shake.stop();
      builder.pick(null);
      ui.closeSheet();
      windows.closeAll();
      ui.toast('');
      news.open(entries);
      ([0, 1, 2] as View[]).forEach((view) => engine.openView(view));
      map.enter();
      clock.refresh();
      camera.enter(landCorners());
      signs.read();
      [framed, turned] = [null, null];
      if (place) {
        camera.zoomAt(place.zoom, 0, 0);
        camera.goTo(place.x, place.y);
      } else {
        const center = fresh ? dryLand(engine) : engine.cityCenter();
        const [top, , bottom] = engine.tileCorners(center.x, center.y);
        camera.zoomAt(fresh || isDesk() ? NEW_ZOOM : FIRST_ZOOM, 0, 0);
        camera.goTo(top![0], (top![1] + bottom![1]) / 2);
      }
      phase = 0;
      firstPicture();
      founding.hide();
      if (cities.current) menu.hideStart();
    },
    news: () => news.entries,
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

  const exportCity = (): void => {
    if (clock.status.disaster) return ui.toast(SAID.disaster);
    exportFile(engine.saveCity(), cities.current!.name).then(
      (done) => done && ui.toast(SAID.exported),
      () => ui.toast(SAID.exportFailed),
    );
  };
  const createCity = (): void => {
    ui.closeSheet();
    windows.closeAll();
    founding.show();
  };
  const turns = {
    turnSound: (on: boolean): void => {
      change('sound', on);
      sound.turn(on);
    },
    turnAnimation: (on: boolean): void => {
      change('animation', on);
      animation.turn(on);
    },
    turnScreen: (next: Screen): void => {
      change('screen', next);
      chooseScreen();
    },
  };
  const menu: Menu = new Menu(ui, cities, {
    facts: () => clock.status,
    create: () => createCity(),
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
    exportFile: () => exportCity(),
    importFile: () => chooseFile(openFile),
    ...turns,
  });

  const founding: NewCity = new NewCity(engine, {
    edit: () => void editor.enter(),
    begin: (values) =>
      void leave(() => cities.found(values)).catch(trouble),
    leave: () => {
      founding.hide();
      engine.cancelTerrain();
    },
    again: () => sound.play([Heard.terrain]),
    failed: (error) => {
      if (error instanceof Error && error.cause) fail(error);
      else ui.toast(FOUND.failed);
    },
  });

  const editor: TerrainEditor = new TerrainEditor({
    engine,
    builder,
    camera,
    cities,
    clock,
    ui,
    menu,
    founding,
    views,
    show: (place) => {
      sound.endLoop();
      ([0, 1, 2] as View[]).forEach((view) => engine.openView(view));
      map.enter();
      clock.refresh();
      camera.enter(landCorners());
      camera.zoomAt(place?.zoom ?? NEW_ZOOM, camera.middleX, camera.middleY);
      if (place) camera.goTo(place.x, place.y);
      signs.read();
      frameTile(null);
      turned = null;
      firstPicture();
    },
    changed: changedCity,
    failed: trouble,
  });

  // ---- the screen for a mouse ----

  const desk: Desk = new Desk({
    engine,
    camera,
    builder,
    ui,
    info,
    windows,
    menu,
    alert,
    views,
    news,
    cities,
    clock,
    editor,
    pictures,
    turn,
    query: (place) => showQuery(place),
    look,
    center: ({ x, y }) => {
      camera.stop();
      moveTo(engine.tileCorners(x, y));
    },
    create: () => createCity(),
    exportFile: () => exportCity(),
    importFile: () => chooseFile(openFile),
    ...turns,
    changed: changedCity,
    covered: () => menu.starting || founding.open,
  });
  const mouse = new Mouse(stage, camera, {
    on: () => desk.on,
    moves: (event) => {
      if (desk.keys.space) desk.keys.spent();
      // a form or a question keeps its plan
      return desk.keys.space || event.shiftKey || desk.mode !== null || ui.asks || builder.waits;
    },
    press: (x, y) => builder.press(x, y),
    release: (x, y) => builder.release(x, y),
    abort: () => builder.abort(),
    hover: (at) => desk.hover(at),
    click: (x, y, shift) => desk.click(x, y, shift),
    rightClick: (x, y) => desk.rightClick(x, y),
    middleClick: (x, y) => desk.middleClick(x, y),
  });
  desk.cancelStroke = () => mouse.cancel();
  const followChange = (): void => {
    ui.closeBoard();
    views.close();
    // a page or a query moves from the sheet into a window
    const page = info.current;
    const asked = ui.sheetOpen === QUERY ? framed : null;
    if (isDesk()) {
      if (ui.sheetOpen === INFO || asked) ui.closeSheet();
      desk.begin();
      if (page) info.page(page);
      else if (asked) showQuery(asked, true);
    } else desk.end();
    menu.screenChanged();
    editor.screenChanged();
    ui.measure();
  };
  onScreenChange(followChange);
  followScreen();

  // ---- the frames ----

  onFontChange(() => {
    dock.refit();
    overlay.refresh();
    signs.forget();
    map.refresh();
    ui.measure();
    windows.refit();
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
  /** Milliseconds, for the dust, smoke and launches. A page that is away does not miss them. */
  let effectTime = 0;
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
    sound.tick(now);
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
      if (desk.on) desk.keys.tick(delta);
      builder.tick(delta, now);
      if (clock.advance(delta, now)) pending = true;
      const events = engine.events();
      events.forEach(happened);
      news.take(events, now);
      showQuestion();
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
        if (signs.read()) map.refresh();
      }
      // they go on while the time of the city stands, as in the desktop version
      effectTime += delta;
      map.effects(effectTime);
      const [shakenX, shakenY] = shake.tick(delta, camera.zoom, camera.density);
      map.shake(shakenX, shakenY);
      overlay.shake(shakenX / camera.density, shakenY / camera.density);

      // a cell must fit in the frame, except that a frame without a sync always paints one
      map.paint(begin + (changedView ? CHANGE_BUDGET : FRAME_BUDGET), synced ? 0 : LEAST_CELLS, camera.moving && usual > SLOW_FRAME);
      changedView = false;
      animation.tick(delta, !camera.moving, clock.running);
      if (!camera.moving) map.animate(animation.frame, Math.min(ANIMATION_BUDGET, begin + LATEST - performance.now()));
      map.draw();
      ui.update(clock.status);
      builder.fundsChanged(clock.status.funds);
      alert.update(clock.status, builder.tool, now);
      if (editor.open) editor.update();
      else if (!desk.on) dock.update(clock.status.funds, alert.units);
      if (desk.on) desk.update(now);
      overlay.draw();
      info.tick(now);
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
    sound.pageShown(!document.hidden);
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
    news,
    sound,
    signs,
    animation,
    editor,
    desk,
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
      void animation.load();
      void sound.load();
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
guardPresses();
document.querySelector('#failure-reload')!.addEventListener('click', () => location.reload());
start().catch(fail);
