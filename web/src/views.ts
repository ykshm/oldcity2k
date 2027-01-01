// The button below 地上/地下: a small board with switches for what the map leaves out.
import { button, element, find } from './dom';
import { HIDE, type Engine } from './engine';
import { icon } from './icons';
import { change, setting } from './settings';
import { VIEWS } from './view-texts';

/** The switches of the terrain editor, where only these exist. */
const LAND_PARTS: number = HIDE.water | HIDE.trees;

export interface ViewActions {
  /** The map must show something else. */
  changed(): void;
  /** The board opens: close what lies in its place. */
  opens(): void;
}

export class Views {
  private readonly board = find('#view-board');
  private readonly note = element('p', 'note', VIEWS.underground);
  private readonly opener: HTMLButtonElement;
  private readonly parts = new Map<number, HTMLButtonElement>();
  private readonly signs: HTMLButtonElement;

  constructor(
    engine: Engine,
    private readonly actions: ViewActions,
  ) {
    this.opener = button('', icon('eye', 24), VIEWS.title, () => this.show(this.board.hidden === true));
    this.opener.setAttribute('aria-expanded', 'false');
    find('#views').append(this.opener);
    this.board.setAttribute('role', 'group');
    this.board.setAttribute('aria-label', VIEWS.title);

    const row = (name: string, turn: () => void): HTMLButtonElement => {
      const made = button('', `<i>${icon('check', 14)}</i><span>${name.replace('電線', '<wbr>電線')}</span>`, name, () => {
        turn();
        this.update();
        actions.changed();
      });
      made.setAttribute('role', 'switch');
      return made;
    };
    for (const [part, name] of VIEWS.parts) {
      this.parts.set(
        part,
        row(name, () => {
          change('hidden', setting('hidden') ^ part);
          engine.hide(setting('hidden'));
        }),
      );
    }
    this.signs = row(VIEWS.signs, () => change('signs', !setting('signs')));
    this.board.append(...this.parts.values(), this.signs, this.note);
    this.note.hidden = true;
    // the map asks `close` itself: the first tap there does nothing else
    document.addEventListener(
      'pointerdown',
      ({ target }) => {
        if (target instanceof Element && !target.closest('#view-board, #views, #map')) this.close();
      },
      true,
    );
    engine.hide(setting('hidden'));
    this.update();
  }

  /** True when it was open. */
  close(): boolean {
    const open = !this.board.hidden;
    if (open) this.show(false);
    return open;
  }

  /** The underground view hides nothing. */
  showLayer(underground: boolean): void {
    for (const row of [...this.parts.values(), this.signs]) row.disabled = underground;
    this.note.hidden = !underground;
  }

  /** The terrain editor has only a part of the switches. */
  showLand(land: boolean): void {
    this.parts.forEach((row, part) => (row.hidden = land && !(part & LAND_PARTS)));
    this.signs.hidden = land;
    this.close();
  }

  private show(shown: boolean): void {
    if (shown) this.actions.opens();
    this.board.hidden = !shown;
    this.opener.setAttribute('aria-expanded', String(shown));
  }

  /** The switches, for the other places of the page that show them: what it is, its name, and whether it is on. */
  get rows(): { part: number | 'signs'; name: string; on: boolean; hidden: boolean }[] {
    return [...VIEWS.parts.map(([part, name]) => ({ part, name })), { part: 'signs' as const, name: VIEWS.signs }].map(({ part, name }) => {
      const row = part === 'signs' ? this.signs : this.parts.get(part)!;
      return { part, name, on: row.getAttribute('aria-checked') === 'true', hidden: row.hidden === true };
    });
  }

  turn(part: number | 'signs'): void {
    (part === 'signs' ? this.signs : this.parts.get(part)!).click();
  }

  private update(): void {
    this.parts.forEach((row, part) => row.setAttribute('aria-checked', String((setting('hidden') & part) !== 0)));
    this.signs.setAttribute('aria-checked', String(setting('signs')));
    // something is left out: the button tells it
    const less = setting('hidden') !== 0 || !setting('signs');
    this.opener.classList.toggle('on', less);
    this.opener.setAttribute('aria-label', less ? VIEWS.titleHiding : VIEWS.title);
  }
}
