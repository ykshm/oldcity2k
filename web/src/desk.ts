// The screen for a mouse (docs/web-port/pc.md): a bar with menus on top, the tools at the
// left, a bar with the state of the city below. It makes its parts when it begins to show
// and takes them away at its end, so that the screen for a phone stays as it is.
import type { Alert } from './disasters';
import type { Builder } from './builder';
import type { Camera } from './camera';
import { cardOf, Known, SIGN, signTool, unitOf, type Card } from './catalog';
import type { Cities } from './cities';
import type { Clock } from './clock';
import { DESK, KEY_ROWS, MOUSE_ROWS, pullHint, SPEED_NAMES, TUNNEL } from './desk-texts';
import { Keys } from './desk-keys';
import { menus, type Entry } from './desk-menus';
import { GROUPS, groupOf, sameTool, type DeskGroup } from './desk-tools';
import { button, element, find, money, write } from './dom';
import { LandTool, PlanQuestion, PlanState, Speed, Unit, type Engine, type Place, type Plan, type Tool } from './engine';
import { toolHelp, type HelpBoard } from './help';
import { icon, mark, type IconName } from './icons';
import type { Info, InfoPage } from './info';
import { ADVICE, disasterName, DISASTER_PAGE, UNIT } from './info-texts';
import type { TerrainEditor } from './landscape';
import type { Menu } from './menu';
import type { News, NewsEntry } from './news';
import type { Pictures } from './pictures';
import type { Screen } from './settings';
import { WEATHER } from './small-texts';
import { tip, Tips } from './tips';
import { bars, MOST_DEMAND, type Interface } from './ui';
import type { Views } from './views';
import type { Windows } from './windows';
import { CHOICES, missingText, outputText, planText, priceText, reasonText } from './words';

/** What the bars cover, in CSS pixels. desk.css has the same numbers. */
const COVERED = { top: 32, bottom: 32, left: 180, right: 0 };
/** A longer press opens the list of a category. */
const LONG_PRESS = 350;
/** Between the mouse and the board with the cost. */
const TAG_GAP = 16;
const READ_MS = 400;
/** A new message stays in the bar this long while no tool is chosen. */
const NEWS_MS = 12000;
const KEYS_KEY = 'keys';
const DISASTER_KEY = 'start-disaster';

export type Mode = 'ask' | 'center';

export interface DeskParts {
  engine: Engine;
  camera: Camera;
  builder: Builder;
  ui: Interface;
  info: Info;
  windows: Windows;
  menu: Menu;
  alert: Alert;
  views: Views;
  news: News;
  cities: Cities;
  clock: Clock;
  editor: TerrainEditor;
  pictures: Pictures;
  turn(counterClockwise: boolean): void;
  query(place: Place): void;
  look(x: number, y: number): void;
  /** Move the map to a tile. */
  center(place: Place): void;
  create(): void;
  exportFile(): void;
  importFile(): void;
  turnSound(on: boolean): void;
  turnAnimation(on: boolean): void;
  turnScreen(screen: Screen): void;
  /** The player changed the city. */
  changed(): void;
  /** The first screen or a new city covers the map. */
  covered(): boolean;
}

interface Text {
  title: string;
  cost: string;
  note: string;
  rest: string;
  bad: boolean;
}

export class Desk {
  on = false;
  mode: Mode | null = null;
  keys!: Keys;
  private tips!: Tips;
  private readonly game = find('#game');
  private made: HTMLElement[] = [];
  private stop = new AbortController();
  /** The last tool of each category. */
  private readonly last = new Map<DeskGroup, number>();
  private readonly cells = new Map<DeskGroup | 'sign' | 'ask', HTMLButtonElement>();
  /** The open menu or list, and the button that opened it. */
  private pop: HTMLElement | null = null;
  private opener: HTMLElement | null = null;
  /** The list came while the button was still down: the release can choose in it. */
  private holding = false;
  private at: [number, number] | null = null;
  private tagText = '';
  private tagSize = [0, 0];
  private readAt = -Infinity;
  private newest: NewsEntry | undefined;
  private newestAt = -Infinity;
  /** The parts that change. */
  private readonly live: Record<string, HTMLElement> = {};
  private speeds: HTMLButtonElement[] = [];
  private switches: HTMLButtonElement[] = [];
  private toolColumn = element('div');
  private landColumn = element('div');

  constructor(readonly parts: DeskParts) {}

  // ---- in and out ----

  begin(): void {
    const { ui, builder } = this.parts;
    this.on = true;
    this.stop = new AbortController();
    this.tips = new Tips(this.game);
    this.keys = new Keys(this);
    const tag = (this.live.tag = element('div'));
    [tag.id, tag.hidden] = ['tag', true];
    this.made = [this.makeMenus(), this.makeColumn(), this.makeStatus(), tag];
    this.game.append(...this.made);
    this.parts.windows.begin();
    this.parts.editor.place(this.landColumn);
    ui.desk = () => COVERED;
    builder.direct = true;
    find('#dock').hidden = !this.parts.editor.open;

    const { signal } = this.stop;
    document.addEventListener(
      'pointerdown',
      ({ target }) => {
        const inside = (names: string): boolean => target instanceof Element && target.closest(names) !== null;
        if (this.pop && !this.pop.contains(target as Node) && !this.opener?.contains(target as Node)) this.closePop();
        if (ui.boardOpen && !inside('#board')) ui.closeBoard();
      },
      { signal, capture: true },
    );
    document.addEventListener(
      'pointerup',
      ({ target }) => {
        const row = this.holding && target instanceof Element ? target.closest<HTMLButtonElement>('.fly button') : null;
        this.holding = false;
        row?.click();
      },
      { signal },
    );
    // a button that the mouse pressed must not take the keys
    document.addEventListener('click', ({ detail }) => detail > 0 && document.activeElement?.matches('button, input[type=range]') && (document.activeElement as HTMLElement).blur(), { signal });
  }

  end(): void {
    const { ui, builder, clock, editor, windows } = this.parts;
    this.on = false;
    windows.end();
    this.mode = null;
    this.closePop();
    this.stop.abort();
    this.keys.end();
    this.tips.end();
    editor.place(find('#tools'));
    this.made.forEach((part) => part.remove());
    this.made = [];
    this.cells.clear();
    ui.desk = null;
    clock.waits = false;
    builder.direct = false;
    find('#dock').classList.remove('bare', 'whole');
    find('#map').style.cursor = '';
  }

  /** The player can use the map and the keys. */
  get playing(): boolean {
    return this.on && !this.parts.covered() && document.documentElement.dataset.state === 'ready';
  }

  /** A question of the city waits for its answer before any other window opens. */
  unlessAsked(run: () => void): void {
    if (this.parts.ui.asks) this.parts.ui.toast(DESK.stopAnswer);
    else run();
  }

  // ---- the parts ----

  private makeMenus(): HTMLElement {
    const bar = element('header');
    bar.id = 'menubar';
    bar.setAttribute('aria-label', DESK.menu);
    for (const [name, entries] of menus(this)) {
      const open = (): void => this.openPop(opener, this.rowsOf(entries()), 'below');
      const opener = button('menu-name', name, '', () => (this.opener === opener ? this.closePop() : open()));
      opener.setAttribute('aria-expanded', 'false');
      opener.addEventListener('pointerenter', () => this.opener?.matches('.menu-name') && this.opener !== opener && open());
      bar.append(opener);
    }
    const { info } = this.parts;
    this.live.city = tip(element('span', 'city-name'), DESK.city);
    this.live.people = element('span');
    this.live.date = element('span', 'date');
    this.live.funds = tip(
      button('funds', '', '', () => this.unlessAsked(() => info.page('budget'))),
      DESK.funds,
      'B',
    );
    bar.append(element('i', 'gap'), this.live.city, this.live.people, this.live.date, this.live.funds);
    return bar;
  }

  private makeColumn(): HTMLElement {
    const column = element('nav');
    column.id = 'column';
    column.setAttribute('aria-label', DESK.tools);
    const groups = element('div', 'cells c3');
    groups.append(...GROUPS.map((group) => this.groupCell(group)));
    const own = element('div', 'cells c2');
    const cell = (name: string, picture: IconName, label: string, key: string, run: () => void): HTMLButtonElement => {
      const made = button('cell flat', `${icon(picture, 18)}${name}`, label, run);
      return tip(made, label, key);
    };
    const sign = cell(DESK.sign, 'sign', DESK.sign, '', () => this.pick(SIGN));
    tip(sign, () => this.helpParts(toolHelp(signTool, () => undefined)));
    const ask = cell(DESK.ask, 'ask', DESK.asking, 'Z', () => this.setMode('ask'));
    this.cells.set('sign', sign).set('ask', ask);
    own.append(sign, ask);
    this.toolColumn = element('div', 'column-part');
    this.toolColumn.append(groups, own);
    this.landColumn = element('div', 'column-part');

    const { builder, info, views } = this.parts;
    const small = (picture: IconName, label: string, key: string, run: () => void, name = ''): HTMLButtonElement => {
      const made = button(name ? 'cell flat' : 'cell', `${icon(picture, 20)}${name}`, label, run);
      return tip(made, label, key);
    };
    const map = element('div', 'cells c3');
    this.live.center = small('target', DESK.center, 'C', () => this.setMode('center'));
    this.live.mapWindow = small('map', DESK.mapWindow, 'M', () => this.unlessAsked(() => info.page('maps')));
    this.live.mapWindow.classList.add('city-only');
    map.append(
      small('turnLeft', DESK.turnLeft, ',', () => this.turn(true)),
      small('turnRight', DESK.turnRight, '.', () => this.turn(false)),
      this.live.center,
      small('minus', DESK.smaller, 'Q', () => this.zoom(-1)),
      small('plus', DESK.larger, 'E', () => this.zoom(1)),
      this.live.mapWindow,
    );
    const layers = (this.live.layers = element('div', 'cells c2 layers'));
    layers.append(
      tip(button('cell flat', DESK.ground, DESK.groundView, () => builder.showUnderground(false)), DESK.groundView, 'V'),
      tip(button('cell flat', DESK.underground, DESK.undergroundView, () => builder.showUnderground(true)), DESK.undergroundView, 'U'),
    );
    const list = element('div', 'switches');
    this.switches = views.rows.map(({ part, name }) => {
      const made = button('', `<i>${icon('check', 12)}</i><span>${name}</span>`, '', () => views.turn(part));
      made.setAttribute('role', 'switch');
      return made;
    });
    list.append(...this.switches);
    column.append(this.toolColumn, this.landColumn, element('h3', '', DESK.map), map, element('h3', '', DESK.menus.view), layers, list);
    return column;
  }

  private groupCell(group: DeskGroup): HTMLElement {
    const { name, long, tools } = group;
    const box = element('div', 'cell-box');
    let timer = 0;
    let listed = false;
    const list = (): void => this.openPop(box, this.toolRows(group), 'right');
    const cell = button('cell group', `${mark(group.icon, 22)}<span>${name}</span>`, long, () => {
      if (!listed) this.takeLast(group, list);
      listed = false;
    });
    cell.addEventListener('pointerdown', (event) => {
      listed = false;
      clearTimeout(timer);
      if (event.button === 2) return list();
      if (event.button === 0) {
        timer = window.setTimeout(() => {
          [listed, this.holding] = [true, true];
          list();
        }, LONG_PRESS);
      }
    });
    for (const event of ['pointerup', 'pointerleave', 'pointercancel']) cell.addEventListener(event, () => clearTimeout(timer));
    const more = button('more', '', `${long}の一覧`, () => (this.opener === box ? this.closePop() : list()));
    tip(cell, () => {
      const known = this.last.get(group);
      if (tools.every(({ tool }) => tool < 0) && !this.parts.clock.status.disaster) return `${long}。${DESK.onlyDisaster}`;
      return `${long}${known === undefined ? '' : `: ${cardOf(known).name}`}。${DESK.hold}`;
    });
    tip(more, '');
    this.cells.set(group, cell);
    box.append(cell, more);
    return box;
  }

  private makeStatus(): HTMLElement {
    const { info, ui } = this.parts;
    const bar = element('footer');
    bar.id = 'statusbar';
    bar.setAttribute('aria-label', DESK.status);
    const now = (this.live.now = element('div', 'now', '<b></b><output></output><span class="text-note"></span><span class="text-rest"></span>'));
    now.setAttribute('role', 'status');
    this.live.undo = tip(button('undo', `${icon('undo', 16)}${DESK.undo}`, '', () => this.undo()), DESK.undoNote, 'Ctrl + Z');
    this.live.weather = tip(element('span', 'city-only'), DESK.weather);
    const demand = (this.live.demand = element('span', 'demand', '<i class="r"></i><i class="c"></i><i class="i"></i>'));
    demand.setAttribute('role', 'img');
    demand.setAttribute('aria-label', DESK.demandName);
    const demandCell = tip(element('span', 'city-only'), DESK.demand);
    demandCell.append(demand);
    this.live.state = tip(button('city-only', '', '', () => this.unlessAsked(() => info.page('disasters'))), DESK.state);
    const speeds = element('span', 'speeds city-only');
    this.speeds = SPEED_NAMES.map((name, at) => tip(button('', at ? bars(at) : icon('pause', 16), name, () => ui.choose((Speed.pause + at) as Speed)), name, at ? String(at) : 'Space'));
    speeds.append(...this.speeds);
    this.live.direction = tip(element('span'), DESK.direction);
    this.live.zoom = tip(element('span', 'zoom'), DESK.zoom);
    bar.append(now, this.live.undo, this.live.weather, demandCell, this.live.state, speeds, this.live.direction, this.live.zoom);
    return bar;
  }

  // ---- menus and lists ----

  private rowsOf(entries: Entry[]): HTMLElement {
    const list = element('div', 'menu-list');
    for (const entry of entries) {
      if (entry === '-') list.append(element('hr'));
      else if (typeof entry === 'string') list.append(element('small', '', entry));
      else {
        const { label, key = '', run, on, radio, disabled = false } = entry;
        const row = button('', `<i>${on ? (radio ? '●' : icon('check', 14)) : ''}</i><span>${label}</span>${key ? `<kbd>${key}</kbd>` : ''}`, '', () => {
          this.closePop();
          run?.();
        });
        row.disabled = disabled;
        if (on !== undefined) row.setAttribute('aria-pressed', String(on));
        list.append(row);
      }
    }
    return list;
  }

  private toolRows(group: DeskGroup): HTMLElement {
    const { builder, clock, alert, pictures, ui } = this.parts;
    const list = element('div', 'fly');
    list.setAttribute('aria-label', group.long);
    const tools = this.tools();
    for (const card of group.tools) {
      const row = button('', '', '', () => {
        if (card.tool < 0 && !clock.status.disaster) return ui.toast(DESK.onlyDisaster);
        const tool = tools.find((known) => known.tool === card.tool);
        if (tool && !tool.available) return ui.toast(missingText(tool, card.name).long);
        this.closePop();
        this.pick(card.tool);
      });
      row.dataset.tool = String(card.tool);
      const tool = tools.find((known) => known.tool === card.tool);
      const missing = tool && !tool.available ? missingText(tool, card.name) : null;
      const unit = card.tool < 0 ? ((-1 - card.tool) as Unit) : null;
      const price = unit !== null ? (clock.status.disaster ? DESK.unitsLeft(alert.left(unit)) : '—') : missing ? missing.short : priceText(tool!);
      const output = tool?.output ? `<small>${outputText(tool)}</small>` : '';
      row.append(pictures.art(card, 30), element('span', 'name', `<b>${card.name}</b>${output}`), element('span', 'price', price));
      if (missing || (unit !== null && !clock.status.disaster)) row.setAttribute('aria-disabled', 'true');
      row.setAttribute('aria-pressed', String(builder.tool?.tool === card.tool));
      if (tool) tip(row, () => this.helpParts(toolHelp(tool, () => undefined)));
      list.append(row);
    }
    return list;
  }

  private helpParts({ title, top, text }: HelpBoard): HTMLElement[] {
    return [element('h4', '', title), ...top, text];
  }

  private openPop(opener: HTMLElement, pop: HTMLElement, side: 'below' | 'right' | [number, number]): void {
    this.closePop();
    this.tips.hide();
    pop.classList.add('pop');
    [this.pop, this.opener] = [pop, opener];
    opener.setAttribute('aria-expanded', 'true');
    this.game.append(pop);
    const area = opener.getBoundingClientRect();
    const [x, y] = side === 'below' ? [area.left, COVERED.top] : side === 'right' ? [COVERED.left + 4, area.top] : side;
    pop.style.left = `${Math.max(4, Math.min(x, window.innerWidth - pop.offsetWidth - 4))}px`;
    pop.style.top = `${Math.max(COVERED.top, Math.min(y, window.innerHeight - pop.offsetHeight - 4))}px`;
  }

  closePop(): boolean {
    if (!this.pop) return false;
    this.pop.remove();
    this.opener?.setAttribute('aria-expanded', 'false');
    [this.pop, this.opener, this.holding] = [null, null, false];
    this.tips.hide();
    return true;
  }

  /** The arrows go through an open menu. True when the key was for it. */
  popKey({ code }: KeyboardEvent): boolean {
    if (!this.pop || (code !== 'ArrowDown' && code !== 'ArrowUp')) return false;
    const rows = [...this.pop.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const now = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = code === 'ArrowDown' ? now + 1 : now < 0 ? rows.length - 1 : now - 1 + rows.length;
    rows[next % rows.length]?.focus();
    return true;
  }

  // ---- what the buttons, the keys and the mouse do ----

  private tools(): Tool[] {
    return [...this.parts.engine.tools(), signTool];
  }

  /** Take a tool, if the city has it. */
  pick(number: number): void {
    const { builder, ui, alert } = this.parts;
    const unit = number < 0 && number !== SIGN;
    const group = groupOf(number);
    if (unit) {
      if (!this.parts.clock.status.disaster) return ui.toast(DESK.onlyDisaster);
      if (group) this.last.set(group, number);
      this.mode = null;
      if (builder.tool?.tool !== number) alert.choose((-1 - number) as Unit);
      return;
    }
    const tool = this.tools().find((known) => known.tool === number);
    if (!tool) return;
    if (!tool.available) return ui.toast(missingText(tool, cardOf(number).name).long);
    if (group) this.last.set(group, number);
    this.mode = null;
    ui.closeTask();
    // the bulldozer works in both views
    builder.pick(tool, number === Known.demolish);
  }

  private takeLast(group: DeskGroup, list: () => void): void {
    const { builder, clock, alert, ui } = this.parts;
    this.closePop();
    if (group.tools[0]!.tool < 0) {
      if (!clock.status.disaster) return ui.toast(DESK.onlyDisaster);
      const first = [Unit.police, Unit.fire, Unit.military].find((unit) => alert.left(unit) > 0) ?? Unit.police;
      return this.pick(this.last.get(group) ?? -1 - first);
    }
    const tools = this.tools();
    const has = (number: number | undefined): boolean => tools.some(({ tool, available }) => tool === number && available !== 0);
    const known = this.last.get(group);
    const next = has(known) ? known : group.tools.find(({ tool }) => has(tool))?.tool;
    if (next === undefined) return list();
    if (builder.tool?.tool !== next) this.pick(next);
  }

  /** The next or the last tool of the category that the city has. */
  neighbor(direction: 1 | -1): void {
    const { tool } = this.parts.builder;
    const cards: Card[] = (tool && groupOf(tool.tool)?.tools) || [];
    if (!tool) return;
    const tools = this.tools();
    const now = cards.findIndex((card) => card.tool === tool.tool);
    for (let step = 1; step < cards.length; step++) {
      const card = cards[(now + direction * step + cards.length * step) % cards.length]!;
      if (card.tool < 0 || tools.some((known) => known.tool === card.tool && known.available)) return this.pick(card.tool);
    }
  }

  setMode(mode: Mode): void {
    const { builder, editor, ui } = this.parts;
    if (editor.open) {
      // its tool stays chosen
      this.mode = this.mode === mode ? null : mode;
      return;
    }
    const next = this.mode === mode ? null : mode;
    ui.closeTask();
    builder.pick(null, true);
    this.mode = next;
  }

  /** Put away what is in the hand. True when there was something. */
  drop(): boolean {
    const { builder, editor } = this.parts;
    if (this.mode) {
      this.mode = null;
      return true;
    }
    if (editor.open || !builder.tool) return false;
    builder.pick(null, true);
    return true;
  }

  zoom(direction: 1 | -1): void {
    const { camera, ui } = this.parts;
    if (!camera.step(direction)) ui.toast(direction > 0 ? DESK.largest : DESK.smallest);
  }

  /** One pixel of the large pictures on one of the screen. */
  wholePixels(): void {
    const { camera } = this.parts;
    camera.stop();
    camera.zoomAt(1, camera.middleX, camera.middleY);
  }

  turn(counterClockwise: boolean): void {
    this.unlessAsked(() => this.parts.turn(counterClockwise));
  }

  undo(): void {
    const { editor, builder, engine, ui } = this.parts;
    if (builder.busy) return;
    if (editor.open) return editor.undo();
    if (!engine.canUndo() || !engine.undo()) return ui.toast(DESK.nothing);
    ui.closeTask();
    this.parts.changed();
    builder.again();
    ui.toast(DESK.undone);
  }

  togglePage(id: InfoPage['id']): void {
    const { info, windows } = this.parts;
    if (windows.has(id)) windows.close(id);
    else info.page(id);
  }

  /** The list of the keys and of what the mouse does. */
  showKeys(): void {
    const { ui } = this.parts;
    if (ui.sheetOpen === KEYS_KEY) return ui.closeSheet();
    const body = element('div', 'stack');
    const table = (rows: typeof KEY_ROWS): HTMLElement => {
      const list = element('dl', 'keys');
      for (const [what, ...keys] of rows) list.append(element('dt', '', what), element('dd', '', keys.map((key) => `<kbd>${key}</kbd>`).join(' ')));
      return list;
    };
    body.append(element('h3', '', 'マウス'), table(MOUSE_ROWS), element('h3', '', 'キー'), table(KEY_ROWS));
    ui.openSheet(KEYS_KEY, DESK.keys, body, { roomy: true });
  }

  startDisaster(disaster: number): void {
    const { ui, engine, clock, info } = this.parts;
    const body = element('div', 'stack');
    const foot = element('div', 'pair');
    foot.append(
      button('ghost', TUNNEL.leave, '', () => ui.closeSheet()),
      button('primary', DISASTER_PAGE.answer, '', () => {
        ui.closeSheet();
        const { ended, disaster: running, question } = clock.status;
        if (ended || running || question) return ui.toast(ended ? DESK.ended : DESK.running);
        const started = engine.startDisaster(disaster, info.place(false).center());
        this.parts.changed();
        if (!started) ui.toast(DISASTER_PAGE.refused(disaster));
      }),
    );
    body.append(element('p', 'question', DISASTER_PAGE.question(disaster)));
    ui.openSheet(DISASTER_KEY, disasterName(disaster), body, { foot });
  }

  /** One thing after the other, from the last one that opened. */
  escape(): void {
    const { ui, builder } = this.parts;
    if (this.closePop()) return;
    if (ui.boardOpen) return ui.closeBoard();
    if (this.cancelStroke()) return;
    if (ui.sheetOpen && !ui.asks && !ui.isPage) return ui.closeSheet();
    if (this.drop()) return;
    if (ui.sheetOpen && !ui.asks) return ui.closeSheet();
    if (!ui.asks && !this.parts.editor.open && this.parts.windows.closeFront()) return;
    if (builder.plan && this.parts.editor.open) builder.cancel();
  }

  /** main.ts puts the mouse here. */
  cancelStroke = (): boolean => false;

  // ---- the mouse on the map ----

  hover(at: [number, number] | null): void {
    this.at = at;
    this.parts.builder.hover(at);
  }

  private tileAt(x: number, y: number): Place | null {
    return this.parts.engine.tileAt(...this.parts.camera.toCity(x, y));
  }

  click(x: number, y: number, shift: boolean): void {
    const { editor, query, center } = this.parts;
    const tile = this.tileAt(x, y);
    if (!tile) return;
    if (this.mode === 'center') return center(tile);
    if (!editor.open && (shift || this.mode === 'ask' || !this.parts.builder.tool)) this.unlessAsked(() => query(tile));
  }

  rightClick(x: number, y: number): void {
    const { editor, query, center } = this.parts;
    if (this.drop() || editor.open) return;
    const tile = this.tileAt(x, y);
    if (!tile) return;
    const rows = this.rowsOf([
      { label: DESK.here, run: () => center(tile) },
      { label: DESK.asking, run: () => this.unlessAsked(() => query(tile)) },
      { label: DESK.remove, run: () => this.unlessAsked(() => this.demolish(tile)) },
    ]);
    this.openPop(find('#map'), rows, [x, y]);
  }

  private demolish(tile: Place): void {
    const tool = this.tools().find(({ tool }) => tool === Known.demolish);
    if (tool) this.parts.builder.once(tool, tile);
  }

  middleClick(x: number, y: number): void {
    const { engine, editor, builder, ui } = this.parts;
    const tile = this.tileAt(x, y);
    if (!tile || editor.open) return;
    const tool = sameTool(engine.query(tile.x, tile.y), builder.underground);
    if (tool === null) ui.toast(DESK.noTool);
    else this.pick(tool);
  }

  // ---- what changes ----

  /** Runs in each frame. */
  update(now: number): void {
    const { clock, camera, engine, editor, builder, cities, views, info, windows, ui } = this.parts;
    const { status } = clock;
    const { live } = this;
    clock.waits = info.stops;
    windows.dim(ui.asks);

    write(live.city!, cities.current?.name ?? '');
    write(live.people!, `人口 ${status.population.toLocaleString('en-US')}`);
    write(live.date!, `${status.year}年${status.month}月${status.day}日`);
    write(live.funds!, money(status.funds));
    live.funds!.classList.toggle('minus', status.funds < 0);

    const chosen = builder.tool?.tool;
    for (const [group, cell] of this.cells) {
      const on = group === 'ask' ? this.mode === 'ask' : group === 'sign' ? chosen === SIGN : chosen !== undefined && !editor.open && group.tools.some(({ tool }) => tool === chosen);
      press(cell, on);
      if (typeof group !== 'string' && group.tools[0]!.tool < 0) cell.classList.toggle('off', status.disaster === 0);
    }
    press(live.center!, this.mode === 'center');
    press(live.mapWindow!, windows.has('maps'));
    [...live.layers!.children].forEach((cell, at) => press(cell as HTMLElement, builder.underground === (at === 1)));
    this.speeds.forEach((cell, at) => press(cell, status.speed === Speed.pause + at));
    views.rows.forEach(({ on, hidden }, at) => {
      const row = this.switches[at]!;
      if (row.getAttribute('aria-checked') !== String(on)) row.setAttribute('aria-checked', String(on));
      if (row.hidden !== hidden) row.hidden = hidden;
      row.disabled = builder.underground;
    });

    const undo = editor.open ? editor.canUndo : engine.canUndo();
    (live.undo as HTMLButtonElement).disabled = !undo || builder.busy;
    [...live.demand!.children].forEach((bar, at) => {
      const part = Math.max(-1, Math.min(1, [status.demandHomes, status.demandCommerce, status.demandIndustry][at]! / MOST_DEMAND));
      const { style, classList } = bar as HTMLElement;
      const value = Math.abs(part).toFixed(2);
      if (style.getPropertyValue('--v') !== value) style.setProperty('--v', value);
      classList.toggle('neg', part < 0);
    });
    if (now - this.readAt > READ_MS) {
      this.readAt = now;
      write(live.weather!, WEATHER[engine.weather()] ?? '');
    }
    const wanted = ADVICE[status.advice];
    write(live.state!, status.disaster ? disasterName(status.disaster) : wanted ? DESK.wanted(wanted) : DESK.calm);
    live.state!.classList.toggle('alarm', status.disaster !== 0);
    write(live.direction!, DESK.directions[status.rotation] ?? '');
    write(live.zoom!, `${Math.round(camera.zoom * 100)}%`);

    this.showLand();
    const text = this.text(now);
    this.showNow(text);
    this.showTag(text);
    const moving = this.parts.camera.held || this.keys.space;
    const cursor = moving ? 'grabbing' : this.mode === 'ask' ? 'help' : this.mode === 'center' || builder.tool ? 'crosshair' : '';
    const { style } = find('#map');
    if (style.cursor !== cursor) style.cursor = cursor;
  }

  /** The terrain editor: only some tools have something to choose, and only the two of the sea wait for a button. */
  private showLand(): void {
    const { editor } = this.parts;
    const { classList } = find('#dock');
    const { tool } = editor.facts;
    const whole = editor.open && (tool === LandTool.raiseSea || tool === LandTool.lowerSea);
    classList.toggle('whole', whole);
    classList.toggle('bare', editor.open && !whole && find('.land-options').hidden === true);
  }

  private text(now: number): Text {
    const { builder, editor, alert, news, clock } = this.parts;
    const { tool, plan, answers } = builder;
    const empty: Text = { title: '', cost: '', note: '', rest: '', bad: false };
    if (this.mode) return this.mode === 'ask' ? { ...empty, title: DESK.asking, rest: DESK.askHint } : { ...empty, title: DESK.center, rest: DESK.centerHint };
    if (editor.open) return { ...empty, ...editor.words };
    const entry = news.entries.at(-1);
    if (entry !== this.newest) [this.newest, this.newestAt] = [entry, this.newest || clock.status.ageInDays > 0 ? now : -Infinity];
    if (!tool) return { ...empty, rest: entry && now - this.newestAt < NEWS_MS ? entry.text : DESK.idle };

    const { name } = cardOf(tool.tool);
    if (unitOf(tool) !== null) return { ...empty, title: name, rest: `${UNIT.where}(${alert.units})` };
    if (!plan) return { ...empty, title: name, cost: tool.tool === SIGN ? '' : priceText(tool), note: tool.output ? `出力 ${outputText(tool)}` : '', rest: pullHint(tool) };
    if (tool.tool === SIGN) return { ...empty, title: name, note: plan.reason ? reasonText(plan.reason, SIGN) : '', rest: plan.reason ? '' : pullHint(tool), bad: plan.reason !== 0 };
    const answered = [answers.bridge !== undefined && CHOICES[PlanQuestion.bridge]!.name(answers.bridge), answers.connection !== undefined && CHOICES[PlanQuestion.connection]!.name(answers.connection)].filter(Boolean).join('、');
    const { title, count, cost, note, rest, bad } = planText(plan, tool, name, { funds: clock.status.funds, single: false, limited: builder.limited, answered, underground: builder.underground });
    return { title: count ? `${title} ${count}` : title, cost: bad && plan.reason !== 1 ? '' : cost, note, rest, bad };
  }

  private showNow({ title, cost, note, rest, bad }: Text): void {
    const [name, price, first, second] = this.live.now!.children as unknown as HTMLElement[];
    write(name!, title);
    write(price!, cost);
    write(first!, note);
    write(second!, rest);
    first!.classList.toggle('bad', bad);
  }

  /** What the press does, beside the mouse. */
  private showTag({ title, cost, note, rest, bad }: Text): void {
    const { builder, camera } = this.parts;
    const tag = this.live.tag!;
    const plan: Plan | null = builder.plan;
    const { at } = this;
    const shown = plan !== null && at !== null && !builder.waits && !camera.held && !this.mode && !find('#dock').classList.contains('whole');
    if (tag.hidden === shown) tag.hidden = !shown;
    if (!shown) return;
    const unit = unitOf(builder.tool) !== null;
    const lines = unit ? [`<b>${title}</b>`, this.parts.alert.units] : [`<b>${title}${cost ? ` ${cost}` : ''}</b>`, note || rest];
    const text = lines.filter(Boolean).map((line) => `<span>${line}</span>`).join('');
    if (this.tagText !== text) {
      this.tagText = text;
      tag.innerHTML = text;
      this.tagSize = [tag.offsetWidth, tag.offsetHeight];
    }
    tag.classList.toggle('no', bad || plan.state === PlanState.refused);
    const [width, height] = this.tagSize as [number, number];
    const x = at[0] + TAG_GAP + width > camera.width - 4 ? at[0] - TAG_GAP - width : at[0] + TAG_GAP;
    const y = Math.min(Math.max(at[1] + TAG_GAP, COVERED.top + 4), camera.height - COVERED.bottom - height - 4);
    tag.style.transform = `translate(${x}px, ${y}px)`;
  }
}

function press(cell: HTMLElement, on: boolean): void {
  if (cell.getAttribute('aria-pressed') !== String(on)) cell.setAttribute('aria-pressed', String(on));
}
