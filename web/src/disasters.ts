// The page that starts a disaster, and the strip above the tools while one runs.
import { UNITS, unitOf, unitTool } from './catalog';
import { button, element, find, write } from './dom';
import { type Emergency, type Engine, type Place, type Status, type Tool, Unit } from './engine';
import { hold } from './guard';
import { icon, type IconName } from './icons';
import { ALERT, DISASTER_PAGE, disasterName, INFO_TITLES, MENU_DISASTERS, RIOTS, SHOW_PLACE, UNIT } from './info-texts';
import type { InfoPage } from './info';
import { switchRow } from './newcity';
import { sureCard } from './parts';

export const disastersPage: InfoPage = {
  id: 'disasters',
  title: INFO_TITLES.disasters,
  icon: 'flame',
  open: (place) => {
    const { engine } = place;
    const body = element('div', 'stack');
    const allow = switchRow(DISASTER_PAGE.allow, DISASTER_PAGE.allowNote, engine.emergency().disastersOff === 0, (on) => {
      engine.allowDisasters(on);
      place.changed();
    });
    const grid = element('div', 'menu-grid');
    const note = element('p', 'note');
    let sure: HTMLElement | null = null;
    const close = (): void => {
      sure?.remove();
      sure = null;
      for (const entry of entries) entry.classList.remove('on');
    };
    const entries = MENU_DISASTERS.map((disaster, at) => {
      const entry = button('ghost', disasterName(disaster), '', () => {
        close();
        entry.classList.add('on');
        sure = sureCard(
          DISASTER_PAGE.question(disaster),
          DISASTER_PAGE.answer,
          () => {
            close();
            const { ended, disaster: running, question } = place.status();
            if (ended || running || question) return update();
            const started = engine.startDisaster(disaster, place.center());
            place.changed();
            if (started) place.close();
            else place.say(DISASTER_PAGE.refused(disaster));
          },
          close,
        );
        // below the row of the pressed one
        entries[at + 1 - (at % 2)]!.after(sure);
        sure.scrollIntoView({ block: 'nearest' });
      });
      return entry;
    });
    grid.append(...entries);
    body.append(allow, element('h3', '', DISASTER_PAGE.start), note, grid);

    const update = (): void => {
      const { ended, disaster } = place.status();
      // the menu of the screen for a mouse has the same switch
      allow.setAttribute('aria-checked', String(engine.emergency().disastersOff === 0));
      const stops = ended !== 0 || disaster !== 0;
      write(note, ended ? DISASTER_PAGE.ended : disaster ? DISASTER_PAGE.running : '');
      note.hidden = !stops;
      for (const entry of entries) entry.disabled = stops;
    };
    place.show(INFO_TITLES.disasters, body, { refresh: update });
    update();
  },
};

/** The disaster changes many times in a second, but reading it each frame gives nothing. */
const READ_MS = 250;
const LETTERS = ['police', 'fire', 'military'] as const;

export interface AlertActions {
  look(x: number, y: number): void;
  /** Take the tool of a unit, or put it away. */
  pick(tool: Tool | null): void;
  say(text: string): void;
  /** The units changed. */
  changed(): void;
}

export class Alert {
  private readonly root = find('#alert');
  private readonly name = element('b');
  private readonly note = element('small', '', ALERT.note);
  private readonly riot = element('p', 'alert-riot', ALERT.riot);
  private readonly buttons: HTMLButtonElement[];
  private readonly recall: HTMLButtonElement;
  private now: Emergency | null = null;
  private readAt = -Infinity;
  private place = { x: -1, y: -1 };

  constructor(
    private readonly engine: Engine,
    private readonly actions: AlertActions,
  ) {
    const text = element('div', 'dock-text');
    text.append(this.name, this.note);
    const head = element('div', 'alert-head');
    head.append(text, button('ghost', SHOW_PLACE, '', () => this.place.x >= 0 && actions.look(this.place.x, this.place.y)));
    const units = element('div', 'alert-units');
    this.buttons = UNITS.map(({ art }, unit) => {
      const made = button('unit', `${icon(art as IconName, 20)}<span><b></b><small></small></span>`, '', () => this.choose(unit as Unit));
      made.dataset.unit = String(unit);
      return made;
    });
    this.recall = button('unit all', ALERT.recall, '', () => {
      engine.recallUnits();
      this.read();
      actions.changed();
      actions.say(ALERT.recalled);
    });
    units.append(...this.buttons, this.recall);
    this.root.append(head, this.riot, units);
  }

  left(unit: Unit): number {
    const { now } = this;
    if (!now) return 0;
    const kind = LETTERS[unit]!;
    return Math.max(0, now[kind] - now[`${kind}Sent`]);
  }

  choose(unit: Unit): void {
    if (!this.now?.[LETTERS[unit]!]) return this.actions.say(ALERT.none[unit]!);
    this.actions.pick(this.chosen === unit ? null : unitTool(unit));
  }

  private chosen: Unit | null = null;

  /** What the dock tells about the chosen unit. */
  get units(): string {
    if (this.chosen === null) return '';
    return this.left(this.chosen) > 0 ? ALERT.left(this.left(this.chosen)) : UNIT.short;
  }

  read(): void {
    this.readAt = performance.now();
    const now = (this.now = this.engine.emergency());
    if (now.x >= 0) this.place = { x: now.x, y: now.y };
    write(this.name, disasterName(now.disaster));
    this.riot.hidden = !RIOTS.includes(now.disaster);
    this.buttons.forEach((made, unit) => {
      write(made.querySelector('b')!, unit === Unit.military && now.nationalGuard ? ALERT.guard : UNITS[unit]!.name);
      write(made.querySelector('small')!, ALERT.left(this.left(unit as Unit)));
      made.setAttribute('aria-disabled', String(now[LETTERS[unit]!] === 0));
    });
    this.recall.disabled = now.units.length === 0;
  }

  /** The map turned. */
  turned(place: (before: Place) => Place): void {
    if (this.place.x >= 0) this.place = place(this.place);
    this.readAt = -Infinity;
  }

  /** Runs in each frame. */
  update({ disaster }: Status, tool: Tool | null, time: number): void {
    const running = disaster !== 0;
    this.chosen = unitOf(tool);
    if (this.root.hidden === running) {
      this.root.hidden = !running;
      this.readAt = -Infinity;
      this.place = { x: -1, y: -1 };
      // it comes and goes by itself, and the dock moves with it
      hold(this.root);
      hold(find('#dock'));
    }
    if (!running) {
      this.now = null;
      // no unit goes any more
      if (this.chosen !== null) this.actions.pick(null);
      return;
    }
    if (time - this.readAt >= READ_MS) this.read();
    // with a tool above it, only the buttons stay
    this.root.classList.toggle('compact', tool !== null);
    this.buttons.forEach((made, unit) => made.classList.toggle('on', unit === this.chosen));
  }
}
