// The terrain editor of a new city: its bar, its tools, and the strip with the plan. The
// tiles, the handles and the plans go through the builder, as those of the city do.
import type { Builder, Planner } from './builder';
import type { Camera } from './camera';
import type { Cities } from './cities';
import type { Clock } from './clock';
import { button, element, find, firmButton, write } from './dom';
import { PlanState, WHOLE_MAP, type Engine, type LandOptions, type LandPlan, type LandToolFacts, type Place, type Tool } from './engine';
import { HELP, landHelp, type HelpBoard } from './help';
import { icon } from './icons';
import { choiceText, DENSITIES, LAND, LAND_TOOLS, landHint, landPullHint, landText, type LandChoice } from './land-texts';
import type { Menu } from './menu';
import { segments, sliderRow, type NewCity } from './newcity';
import type { Interface } from './ui';
import { isDesk } from './screen';
import type { Views } from './views';

const LEAVE = 'land-leave';
const LONG_TOAST_MS = 6000;

export interface EditorParts {
  engine: Engine;
  builder: Builder;
  camera: Camera;
  cities: Cities;
  clock: Clock;
  ui: Interface;
  menu: Menu;
  founding: NewCity;
  views: Views;
  /** Another land is open in the engine: show it, at a place or as a whole. */
  show(place: Place & { zoom: number } | null): void;
  /** The terrain changed. */
  changed(): void;
  failed(error: unknown): void;
}

export class TerrainEditor implements Planner {
  open = false;
  private readonly game = find('#game');
  private readonly bar = find('#land-bar');
  private readonly undoBox = find('#land-undo');
  private readonly sea = element('small');
  private readonly begin: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly list = element('div', 'land-tools');
  private readonly strip = element('div', 'land-dock');
  private readonly options = element('div', 'land-options');
  private readonly row = element('div', 'dock-row');
  private readonly art = element('span', 'tool-art');
  private readonly title = element('b');
  private readonly note = element('span');
  private readonly rest = element('span');
  /** The finger came down on `about`. It appears where the buttons of a plan were, and the
   * click of a press on them can reach it. */
  private pressed = false;
  private readonly about = button('help', icon('about', 22), HELP.open, (event) => {
    // a click without a pointer comes from the keyboard
    if (this.pressed || event.detail === 0) this.explain();
    this.pressed = false;
  });
  private readonly choice: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly confirm: HTMLButtonElement;
  private tools: LandToolFacts[] = [];
  private readonly choices = new Map<number, LandChoice>();
  private tool: LandToolFacts | null = null;
  /** What the strip shows. */
  words = { title: '', note: '', rest: '', bad: false };
  private seaLevel = 0;
  /** The edits that `undo` did not take back. */
  private edits = 0;
  private before: (Place & { zoom: number }) | null = null;
  private started = false;
  private entering = false;
  private drawn = '';

  constructor(private readonly parts: EditorParts) {
    const { builder } = parts;
    const text = element('div', 'land-title', `<b>${LAND.title}</b>`);
    text.append(this.sea);
    this.begin = button('primary', LAND.begin, '', () => parts.founding.begin());
    this.bar.append(button('ghost', LAND.leave, '', () => this.askLeave()), text, this.begin);

    this.undoButton = button('', '1つ<br>戻す', LAND.undo, () => this.undo());
    this.undoBox.append(this.undoButton);
    this.list.setAttribute('role', 'group');
    this.list.setAttribute('aria-label', LAND.tools);
    this.place(find('#tools'));

    const words = element('div', 'dock-text');
    words.append(this.title, this.note, this.rest);
    this.choice = button('ghost land-choice', '', '', () => this.showOptions(this.options.hidden === true));
    this.cancel = firmButton('ghost', LAND.cancel, () => builder.cancel());
    this.confirm = firmButton('primary', LAND.confirm, () => (builder.plan ? builder.confirm() : builder.selectAll()));
    this.confirm.id = 'land-confirm';
    this.about.addEventListener('pointerdown', () => (this.pressed = true));
    this.row.append(this.art, words, this.about, this.choice, this.cancel, this.confirm);
    this.strip.append(this.options, this.row);
    this.strip.hidden = this.options.hidden = true;
    find('#dock').append(this.strip);
  }

  /** Put the tools into another part of the page: each screen has its own. */
  place(part: HTMLElement): void {
    part.append(this.list);
  }

  /** The page has the other screen now. */
  screenChanged(): void {
    if (this.open) this.pick(this.tool!);
  }

  /** The board about a tool of the list. */
  help(part: HTMLElement): HelpBoard | null {
    const facts = this.tools.find(({ tool }) => String(tool) === part.dataset.land);
    return facts ? landHelp(facts) : null;
  }

  // ---- in and out ----

  /** Go from the screen of a new city to its terrain. The open city waits. */
  async enter(): Promise<void> {
    if (this.open || this.entering) return;
    const { engine, builder, camera, cities, clock, ui, menu, founding, views } = this.parts;
    this.entering = true;
    try {
      // the engine saves nothing while the editor is open
      await cities.save();
      if (!founding.open) return;
      builder.pick(null);
      ui.closeSheet();
      this.before = { x: camera.x, y: camera.y, zoom: camera.zoom };
      engine.openTerrainEditor();
      this.open = cities.held = clock.held = true;
      this.edits = 0;
      this.started = menu.starting;
      menu.hideStart();
      founding.hide();
      builder.planner = this;
      views.showLand(true);
      this.fill();
      this.look(true);
      this.parts.show(null);
      this.pick(this.tools[0]!);
      this.read();
      ui.measure();
      ui.toast(LAND.unsaved, LONG_TOAST_MS);
    } catch (error) {
      this.parts.failed(error);
    } finally {
      this.entering = false;
    }
  }

  /** The editor closed in the engine: the page shows a city again. */
  end(): void {
    if (!this.open) return;
    const { engine, builder, cities, clock, views } = this.parts;
    builder.pick(null);
    builder.planner = engine;
    this.open = cities.held = clock.held = false;
    this.tool = null;
    this.showOptions(false);
    views.showLand(false);
    this.look(false);
  }

  private look(editing: boolean): void {
    this.game.classList.toggle('editing', editing);
    this.bar.hidden = this.undoBox.hidden = this.strip.hidden = !editing;
    find('#dock').hidden = !editing;
    this.parts.ui.measure();
  }

  get canUndo(): boolean {
    return !this.undoButton.disabled;
  }

  private askLeave(): void {
    if (this.edits === 0) return this.leave(true);
    const { ui } = this.parts;
    const body = element('div', 'stack');
    body.append(
      element('p', 'question', LAND.leaveQuestion),
      button('primary', LAND.keep, '', () => this.leave(true)),
      button('ghost danger', LAND.drop, '', () => this.leave(false)),
      element('p', 'note', LAND.dropNote),
      button('ghost', LAND.stay, '', () => ui.closeSheet()),
    );
    ui.openSheet(LEAVE, LAND.leaveTitle, body);
  }

  /** Back to the screen of a new city. */
  private leave(keep: boolean): void {
    if (!this.open) return;
    const { engine, ui, menu, founding } = this.parts;
    // the engine goes back to the terrain that it opened, which can have edits already
    const edited = founding.edited || (keep && this.edits > 0);
    try {
      ui.closeSheet();
      ui.toast('');
      this.parts.builder.pick(null);
      engine.closeTerrainEditor(keep);
      this.end();
      this.parts.show(this.before);
      if (this.started) menu.coverAgain();
      founding.resume(edited);
    } catch (error) {
      this.parts.failed(error);
    }
  }

  // ---- the plans of the builder ----

  private request(tool: number): LandOptions {
    const facts = this.tools.find((known) => known.tool === tool)!;
    const { fill, width, levels, density } = this.choices.get(tool)!;
    return { brush: facts.widestBrush && fill !== 'area' ? width : 0, round: fill === 'round', levels, density };
  }

  plan(tool: number, start: Place, finish: Place): LandPlan {
    return this.parts.engine.planLand(tool, start, finish, this.request(tool));
  }

  build(tool: number, start: Place, finish: Place): LandPlan {
    const built = this.parts.engine.buildLand(tool, start, finish, this.request(tool));
    if (built.state === PlanState.ready) this.edits++;
    this.read();
    return built;
  }

  undo(): void {
    const { engine, builder, ui, changed } = this.parts;
    if (builder.busy || !engine.undo()) return;
    this.edits = Math.max(0, this.edits - 1);
    this.read();
    changed();
    builder.again();
    ui.toast(LAND.undone);
  }

  /** What the bar and the button tell about the terrain. */
  private read(): void {
    const { engine } = this.parts;
    this.seaLevel = engine.terrainFacts().waterLevel;
    write(this.sea, LAND.sea(this.seaLevel + 1));
    this.undoButton.disabled = !engine.canUndo();
    this.drawn = '';
  }

  // ---- the tools ----

  private fill(): void {
    if (this.tools.length) return;
    this.tools = this.parts.engine.landTools();
    for (const { tool, brush } of this.tools) this.choices.set(tool, { fill: 'round', width: brush || 1, levels: 1, density: 100 });
    this.list.append(
      ...this.tools.map((facts) => {
        const [name, picture] = LAND_TOOLS[facts.tool]!;
        const made = button('', `${icon(picture, 24)}<span>${name}</span>`, '', () => this.pick(facts));
        made.dataset.land = String(facts.tool);
        return made;
      }),
    );
  }

  private pick(facts: LandToolFacts): void {
    const { builder, ui, views } = this.parts;
    const { tool, shape } = facts;
    this.tool = facts;
    ui.closeBoard();
    views.close();
    for (const made of this.list.children) made.setAttribute('aria-pressed', String((made as HTMLElement).dataset.land === String(tool)));
    this.art.innerHTML = icon(LAND_TOOLS[tool]![1], 26);
    const own: Tool = { tool, group: -1, shape, size: 1, cost: 0, available: 1, underground: 0, output: 0 };
    builder.pick(own);
    this.showOptions(false);
    this.fillOptions();
    // the screen for a mouse has the room for them
    if (isDesk() && this.hasOptions) this.showOptions(true);
    // it needs no place
    if (shape === WHOLE_MAP) builder.selectAll();
  }

  /** What the chosen tool does. */
  private explain(): void {
    const { ui, views } = this.parts;
    if (!this.tool) return;
    views.close();
    ui.openBoard(landHelp(this.tool));
  }

  private get hasOptions(): boolean {
    return this.tool !== null && (this.tool.widestBrush > 0 || this.tool.mostLevels > 0);
  }

  private showOptions(shown: boolean): void {
    this.options.hidden = !shown;
    this.game.classList.toggle('choosing', shown);
    this.choice.setAttribute('aria-expanded', String(shown));
    this.drawn = '';
  }

  private fillOptions(): void {
    const { tool, choices } = this;
    if (!tool || !this.hasOptions) return this.options.replaceChildren();
    const own = choices.get(tool.tool)!;
    const change = (values: Partial<LandChoice>): void => {
      Object.assign(own, values);
      this.drawn = '';
      this.parts.builder.again();
    };

    if (tool.mostLevels) {
      const turn = (direction: number): void => change({ levels: Math.abs(own.levels) * direction });
      this.options.replaceChildren(
        segments(LAND.levels, LAND.directions.map(([value, name]) => [value, `<b>${name}</b>`]), Math.sign(own.levels), turn),
        sliderRow(LAND.levels, { least: 1, most: tool.mostLevels, step: 1, value: Math.abs(own.levels) }, (levels) => change({ levels: Math.sign(own.levels) * levels })),
      );
      return;
    }
    const width = sliderRow(LAND.width, { least: 1, most: tool.widestBrush, step: 1, value: own.width }, (width) => change({ width }));
    width.hidden = own.fill === 'area';
    this.options.replaceChildren(
      segments(LAND.fill, LAND.fills.map(([value, name, note]) => [value, `<b>${name}</b><small>${note}</small>`]), own.fill, (fill) => {
        width.hidden = fill === 'area';
        change({ fill });
      }),
      width,
    );
    if (tool.hasDensity) {
      const row = element('div', 'land-density', `<span>${LAND.density}</span>`);
      row.append(segments(LAND.density, DENSITIES.map((value) => [value, `<b>${value}%</b>`]), own.density, (density) => change({ density })));
      this.options.append(row);
    }
  }

  /** Runs in each frame, in the place of the strip of the city. */
  update(): void {
    const { tool } = this;
    const { builder } = this.parts;
    if (!tool) return;
    const plan = builder.plan as LandPlan | null;
    const key = `${builder.version} ${plan ? 1 : 0}`;
    if (key === this.drawn) return;
    this.drawn = key;

    const own = this.choices.get(tool.tool)!;
    const whole = tool.shape === WHOLE_MAP;
    const text = plan
      ? landText(plan, tool, own, builder.single && !isDesk(), this.seaLevel)
      : { title: LAND_TOOLS[tool.tool]![0], note: '', rest: isDesk() ? landPullHint(tool) : landHint(tool, own), bad: false };
    this.words = text;
    find('#dock').classList.toggle('planning', plan !== null);
    this.art.hidden = plan !== null;
    write(this.title, text.title);
    write(this.note, text.note);
    this.note.hidden = !text.note;
    this.note.classList.toggle('bad', text.bad);
    write(this.rest, text.rest);
    // a plan needs the place, but the tools of the whole map always show one
    this.about.hidden = plan !== null && !whole;
    if (this.about.hidden) this.pressed = false;
    this.choice.hidden = !this.hasOptions;
    if (this.hasOptions) {
      const [label, value] = choiceText(tool, own);
      this.choice.innerHTML = `<small>${label}</small><b>${value}</b>`;
    }
    this.cancel.hidden = !plan;
    this.confirm.hidden = !plan && !whole;
    write(this.confirm, plan ? LAND.confirm : LAND.again);
    this.confirm.disabled = plan !== null && plan.state !== PlanState.ready;

    // the buttons get a line of their own beside the options, or below a long title
    const { classList } = find('#dock');
    classList.toggle('tall', plan !== null && this.hasOptions);
    if (plan && !this.hasOptions && this.title.scrollWidth > this.title.clientWidth) classList.add('tall');
  }

  /** For the checks in docs/web-port. */
  get facts(): { tool: number; edits: number; seaLevel: number; choice: LandChoice | undefined } {
    const tool = this.tool?.tool ?? 0;
    return { tool, edits: this.edits, seaLevel: this.seaLevel, choice: this.choices.get(tool) };
  }
}
