// The first screen, and what the menu shows in the sheet: the city, the list of
// cities, the settings and the licenses.
import type { Cities } from './cities';
import { button, element, find, money } from './dom';
import { icon, type IconName } from './icons';
import { prepareInput, segments, switchRow } from './newcity';
import { isDesk } from './screen';
import { change, setting, type Screen } from './settings';
import type { CityFacts, CityRecord } from './store';
import { FILE_ERRORS, LICENSES, LIST, MENU, NAME, removal, SAVING, SETTINGS, SITE, START } from './texts';
import type { Interface, SheetOptions } from './ui';
import { versionLine } from './version';

export const MENU_KEY = 'menu';

export interface MenuActions {
  /** The open city as it is now. */
  facts(): Omit<CityFacts, 'difficulty'>;
  create(): void;
  sample(): void;
  open(id: string): void;
  copy(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  exportFile(): void;
  importFile(): void;
  turnSound(on: boolean): void;
  turnAnimation(on: boolean): void;
  turnScreen(screen: Screen): void;
}

const when = ({ year, month }: Pick<CityFacts, 'year' | 'month'>): string => `${year}年${month}月`;
const people = (count: number): string => `人口 ${count.toLocaleString('en-US')}`;
function clock(time: number): string {
  const date = new Date(time);
  const day = date.getFullYear() === new Date().getFullYear() ? '' : `${date.getFullYear()}年`;
  return `${day}${date.getMonth() + 1}月${date.getDate()}日 ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}
/** A text of the player, which is no HTML. */
function text<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, value: string): HTMLElementTagNameMap[K] {
  const made = element(tag, name);
  made.textContent = value;
  return made;
}

export class Menu {
  private readonly start = find('#start');

  constructor(
    private readonly ui: Interface,
    private readonly cities: Cities,
    private readonly actions: MenuActions,
  ) {}

  private show(title: string, body: HTMLElement, options: SheetOptions = {}): void {
    this.ui.openSheet(MENU_KEY, title, body, options);
  }

  /** The way back from a page: to the menu, or none on the first screen. */
  private get home(): SheetOptions {
    return this.start.hidden && !isDesk() ? { back: () => this.open() } : {};
  }

  // ---- the first screen ----

  async showStart(message = ''): Promise<void> {
    const count = await this.cities.store.list().then((list) => list.length, () => 0);
    const entry = (name: string, label: string, run: () => void): HTMLButtonElement => button(name, label, '', run);
    const words = element('div', 'start-words', `<h1>${SITE}</h1><p>${isDesk() ? START.aboutDesk : START.about}</p>`);
    const card = element('div', 'start-card');
    if (message) card.append(element('p', 'start-message', message));
    const kept = count > 0 ? [entry('primary', START.saved, () => void this.list())] : [];
    card.append(
      ...kept,
      entry(kept.length ? 'ghost' : 'primary', START.create, () => this.actions.create()),
      entry('ghost', START.sample, () => this.actions.sample()),
      entry('ghost', START.open, () => this.actions.importFile()),
      entry('plain', START.licenses, () => this.licenses()),
      element('p', 'start-note', START.unrelated),
    );
    this.start.replaceChildren(words, card);
    this.start.onpointerdown = (event) => {
      if (this.ui.sheetOpen && !(event.target as Element).closest('button')) this.ui.closeSheet();
    };
    this.start.hidden = false;
    find('#game').classList.add('outside');
  }

  /** The page has the other screen now. */
  screenChanged(): void {
    const about = this.start.querySelector('.start-words p');
    if (about) about.textContent = isDesk() ? START.aboutDesk : START.about;
  }

  hideStart(): void {
    this.start.hidden = true;
    find('#game').classList.remove('outside');
  }

  /** Show the first screen again as it was. */
  coverAgain(): void {
    this.start.hidden = false;
    find('#game').classList.add('outside');
  }

  get starting(): boolean {
    return !this.start.hidden;
  }

  // ---- the menu ----

  open(): void {
    const { current, failing } = this.cities;
    if (!current) return;
    const facts = this.actions.facts();
    const body = element('div', 'stack');
    const head = button('city-head', '', `${NAME.label} ${current.name}、${MENU.rename}`, () => this.rename());
    const lines = element('span');
    lines.append(text('b', '', current.name), text('small', '', `${when(facts)} ${people(facts.population)}`), text('small', '', money(facts.funds)));
    if (failing) lines.append(text('small', 'bad', SAVING.notSaved));
    head.append(lines, element('span', 'edit', `${icon('edit', 18)}<small>${MENU.rename}</small>`));

    const grid = element('div', 'menu-grid');
    const entries: [IconName, string, () => void][] = [
      ['cities', MENU.cities, () => void this.list()],
      ['fresh', MENU.create, () => this.actions.create()],
      ['save', MENU.exportFile, () => this.actions.exportFile()],
      ['load', MENU.importFile, () => this.actions.importFile()],
      ['settings', MENU.settings, () => this.settings()],
      ['licenses', MENU.licenses, () => this.licenses()],
    ];
    grid.append(...entries.map(([picture, label, run]) => button('menu-entry', `${icon(picture, 22)}<span>${label.replace(/書き出す|から/, '<wbr>$&')}</span>`, '', run)));
    body.append(head, grid, element('p', 'note', MENU.exportNote));
    this.show(MENU.title, body);
  }

  rename(): void {
    const { current } = this.cities;
    if (!current) return;
    // the screen for a mouse has no list of the menu to go back to
    const leave = isDesk() ? () => this.ui.closeSheet() : () => this.open();
    const form = element('form', 'stack');
    const input = element('input');
    prepareInput(input, NAME.label, '');
    input.value = current.name;
    const row = element('div', 'pair');
    const save = button('primary', NAME.save, '', () => undefined);
    save.type = 'submit';
    row.append(button('ghost', NAME.cancel, '', leave), save);
    form.append(input, row);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.cities.rename(input.value);
      input.blur();
      leave();
    });
    // the key only puts the keyboard of a phone away
    input.addEventListener('keydown', (event) => isDesk() && event.key === 'Enter' && !event.isComposing && form.requestSubmit());
    this.show(MENU.rename, form, { ...this.home, full: true });
    input.focus();
  }

  // ---- the list of cities ----

  async list(): Promise<void> {
    const { current } = this.cities;
    let records: CityRecord[] = [];
    let failed = false;
    if (current) await this.cities.save();
    try {
      records = await this.cities.store.list();
    } catch {
      failed = true;
    }

    const body = element('div', 'stack');
    const own = records.filter(({ id }) => id === current?.id);
    body.append(...[...own, ...records.filter((record) => !own.includes(record))].map((record) => this.entry(record, record.id === current?.id)));
    if (failed) body.append(element('p', 'note bad', SAVING.listFailed));
    else if (records.length === 0) body.append(element('p', 'note', LIST.empty));
    body.append(element('p', 'note', LIST.note));
    this.show(MENU.cities, body, { ...this.home, roomy: true });
  }

  private entry(record: CityRecord, playing: boolean): HTMLElement {
    const { id, name } = record;
    const card = element('article', `city${playing ? ' on' : ''}`);
    card.dataset.city = id;
    const open = button('city-open', '', '', () => (playing ? this.ui.closeSheet() : this.actions.open(id)));
    const lines = element('span');
    if (playing) lines.append(text('small', 'playing', LIST.current));
    lines.append(
      text('b', '', name),
      text('small', '', `${when(record)} ${people(record.population)}`),
      text('small', '', money(record.funds)),
      text('small', '', `保存 ${clock(record.savedAt)}`),
    );
    open.append(lines);
    if (!playing) open.append(element('span', 'go', LIST.open));
    const row = element('div', 'pair');
    const copy = button('ghost', LIST.copy, '', () => {
      copy.disabled = true;
      void this.actions.copy(id).then(() => this.list());
    });
    row.append(copy, button('ghost danger', LIST.remove, '', () => this.remove(record)));
    card.append(open, row);
    return card;
  }

  private remove({ id, name }: CityRecord): void {
    const back = (): void => void this.list();
    this.confirm(LIST.remove, removal(name), LIST.remove, () => void this.actions.remove(id), back);
  }

  /** A question with two answers. */
  confirm(title: string, question: string, answer: string, run: () => void, leave?: () => void): void {
    const body = element('div', 'stack');
    const row = element('div', 'pair');
    const back = leave ?? (() => this.ui.closeSheet());
    row.append(button('ghost', NAME.cancel, '', back), button(`primary${answer === LIST.remove ? ' danger' : ''}`, answer, '', run));
    body.append(text('p', 'question', question), row);
    this.show(title, body, leave ? { back: leave } : {});
  }

  /** Why a file did not open. */
  refused(reason: string): void {
    const body = element('div', 'stack');
    body.append(text('p', 'question', reason));
    if (this.cities.current) body.append(element('p', 'note', FILE_ERRORS.stays));
    body.append(button('primary', FILE_ERRORS.close, '', () => this.ui.closeSheet()));
    this.show(FILE_ERRORS.title, body);
  }

  // ---- the settings and the licenses ----

  settings(): void {
    const body = element('div', 'stack settings');
    body.append(
      element('h3', '', SETTINGS.screen),
      segments(SETTINGS.screen, SETTINGS.screens.map(([screen, name]) => [screen, `<b>${name}</b>`]), setting('screen'), (screen) => this.actions.turnScreen(screen)),
      element('h3', '', SETTINGS.font),
      segments(SETTINGS.font, SETTINGS.fonts.map(([font, name]) => [font, `<b>${name}</b>`]), setting('font'), (font) => change('font', font)),
      switchRow(SETTINGS.sound, SETTINGS.soundNote, setting('sound'), (on) => this.actions.turnSound(on)),
      switchRow(SETTINGS.animation, SETTINGS.animationNote, setting('animation'), (on) => this.actions.turnAnimation(on)),
      switchRow(SETTINGS.meter, SETTINGS.meterNote, this.ui.meterShown, (on) => this.ui.showMeter(on)),
      versionLine(),
    );
    this.show(SETTINGS.title, body, this.home);
  }

  licenses(): void {
    const body = element('div', 'stack');
    for (const [title, lines] of LICENSES) body.append(element('h3', '', title), element('div', 'about', lines.map((line) => `<p>${line}</p>`).join('')));
    this.show(MENU.licenses, body, { ...this.home, roomy: true });
  }
}
