// The info sheet: a list of pages, each in the same sheet with an arrow back.
//
// To add a page, write a file that exports an `InfoPage`, and put it into
// `INFO_PAGES` below. docs/web-port/stage4.md
// explains it.
import { budgetPage } from './budget';
import { mapsPage } from './datamaps';
import { disastersPage } from './disasters';
import { button, element, write } from './dom';
import type { Engine, Place, Status } from './engine';
import { bondsPage, ordinancesPage } from './finance';
import { graphsPage } from './graphs';
import type { HelpBoard } from './help';
import { icon, type IconName } from './icons';
import { ADVICE, INFO_TITLES, WANTED } from './info-texts';
import { newsPage, type News } from './news';
import { STOPS } from './desk-texts';
import type { WindowOptions, Windows } from './windows';
import { isDesk } from './screen';
import { industriesPage, neighborsPage, populationPage } from './statistics';
import { INFO, type Interface, type SheetOptions } from './ui';
import { weatherLine } from './weather';

/** The sheet of a question of the city. */
export const QUESTION_KEY = 'question';

export interface PageOptions extends Pick<SheetOptions, 'foot' | 'beside'> {
  /** Where the arrow goes, if not to the page before. */
  back?: () => void;
  /** Called each month while the page shows. Change the texts in their places: a new button loses the finger on it. */
  refresh?: () => void;
  /** Called in each frame while the page shows. */
  tick?: () => void;
  /** The window of the page has another size. */
  resized?: () => void;
}

/** What a page can use. */
export interface InfoPlace {
  readonly engine: Engine;
  readonly news: News;
  status(): Status;
  /** Fill the sheet. */
  show(title: string, body: HTMLElement, options?: PageOptions): void;
  /** Open another page of the list, whose arrow goes to `back`. */
  go(id: InfoPage['id'], back: () => void): void;
  /** The page changed the city: save it, and show it. */
  changed(): void;
  say(text: string): void;
  /** In a window that the player can make larger: the room for a part of the page. */
  room(part: Element): { width: number; height: number } | null;
  /** Open the small board over the page. */
  explain(board: HelpBoard): void;
  /** Close the sheet, and move the map to a tile. */
  look(x: number, y: number): void;
  /** The tile in the middle of the screen. */
  center(): Place;
  /** What the map shows, in large pixels of the city: the middle and the size. */
  view(): { x: number; y: number; width: number; height: number };
  /** Move the map to a tile and leave the sheet open. */
  move(x: number, y: number): void;
  /** Play sounds that the player causes. */
  play(sounds: readonly number[]): void;
  close(): void;
}

export interface InfoPage {
  id: keyof typeof INFO_TITLES;
  title: string;
  icon: IconName;
  open(place: InfoPlace): void;
}

export const INFO_PAGES: InfoPage[] = [
  budgetPage,
  ordinancesPage,
  bondsPage,
  graphsPage,
  mapsPage,
  populationPage,
  industriesPage,
  neighborsPage,
  disastersPage,
  newsPage,
];

export type InfoTools = Pick<InfoPlace, 'engine' | 'news' | 'status' | 'changed' | 'look' | 'center' | 'view' | 'move' | 'play'>;

/** The desktop version stops the time while these are open. */
const STOPPING: readonly string[] = ['budget', 'ordinances'];
/** The key of the window with the list of the pages. */
const LIST = 'list';
/** The windows that the player can make larger: how large they are at first, and at least. */
const SIZES: Partial<Record<InfoPage['id'], Pick<WindowOptions, 'size' | 'least'>>> = {
  graphs: { size: [520, 560], least: [420, 400] },
  // the picture has two pixels for each tile then
  maps: { size: [540, 550], least: [420, 400] },
};

export class Info {
  private pageId: InfoPage['id'] | '' = '';
  private refresh: (() => void) | undefined;
  private follow: (() => void) | undefined;
  private day = -1;

  constructor(
    private readonly ui: Interface,
    private readonly windows: Windows,
    private readonly tools: InfoTools,
  ) {}

  /** The list of the pages. */
  open(): void {
    const body = element('div', 'stack');
    const weather = weatherLine(this.tools.engine);
    body.append(weather.line);
    const wish = element('p', 'wanted', `${WANTED}<b></b>`);
    const update = (): void => {
      const wanted = ADVICE[this.tools.status().advice] ?? '';
      write(wish.querySelector('b')!, wanted);
      if (wanted) weather.line.after(wish);
      else wish.remove();
    };
    update();
    const grid = element('div', 'menu-grid');
    grid.append(
      ...INFO_PAGES.map((page) => {
        const entry = button('menu-entry', `${icon(page.icon, 22)}<span>${page.title}</span>`, '', () => (isDesk() ? this.page(page.id) : page.open(this.place(false, () => this.open(), page.id))));
        entry.dataset.page = page.id;
        return entry;
      }),
    );
    body.append(grid);
    if (isDesk()) return this.windows.show(LIST, INFO, body, { refresh: update, tick: weather.update });
    this.pageId = '';
    this.refresh = undefined;
    // it changes on a day in the middle of the month
    this.follow = weather.update;
    this.ui.openSheet(INFO, INFO, body, { roomy: true });
  }

  /** What the pages get. The pages of a question stay until its answer. */
  place(asks: boolean, before?: () => void, id: InfoPage['id'] | '' = ''): InfoPlace {
    const { ui } = this;
    return {
      ...this.tools,
      show: (title, body, { back = before, foot, beside, refresh, tick } = {}) => {
        ui.openSheet(asks ? QUESTION_KEY : INFO, title, body, { back, foot, fixed: asks, roomy: !beside, beside });
        this.pageId = id;
        this.refresh = refresh;
        this.follow = tick;
      },
      go: (id, back) => INFO_PAGES.find((page) => page.id === id)!.open(this.place(asks, back, id)),
      say: (text) => ui.toast(text),
      room: () => null,
      explain: (board) => ui.openBoard(board),
      close: () => ui.closeSheet(),
    };
  }

  /** What a page in its own window gets. Another page opens in another window. */
  private windowPlace(id: InfoPage['id']): InfoPlace {
    const { ui, windows } = this;
    return {
      ...this.tools,
      show: (title, body, { back, foot, refresh, tick, resized } = {}) => {
        const aside = STOPPING.includes(id) ? element('small', 'stops', STOPS) : undefined;
        windows.show(id, title, body, { back, foot, aside, refresh, tick, resized, ...SIZES[id] });
      },
      go: (other) => this.page(other),
      say: (text) => ui.toast(text),
      room: (part) => windows.room(id, part),
      explain: (board) => ui.openBoard(board),
      close: () => windows.close(id),
    };
  }

  /** Open a page at once. Its arrow goes to the list. On the screen for a mouse it has its own window,
   * and one that is open comes to the front. */
  page(id: InfoPage['id']): void {
    if (!isDesk()) return this.place(false).go(id, () => this.open());
    if (this.windows.has(id)) this.windows.front(id);
    else INFO_PAGES.find((page) => page.id === id)!.open(this.windowPlace(id));
  }

  /** The id of the page that shows in the sheet, or nothing. */
  get current(): InfoPage['id'] | '' {
    return this.ui.sheetOpen === INFO ? this.pageId : '';
  }

  /** On the screen for a mouse, an open window stops the time. */
  get stops(): boolean {
    return STOPPING.some((id) => this.windows.has(id));
  }

  private get shown(): boolean {
    return this.ui.sheetOpen === INFO || this.ui.sheetOpen === QUESTION_KEY;
  }

  month(): void {
    if (this.shown) this.refresh?.();
  }

  /** The player changed the city. */
  changed(): void {
    this.windows.changed();
  }

  /** Runs in each frame. */
  tick(now: number): void {
    if (this.shown) this.follow?.();
    const { ageInDays } = this.tools.status();
    if (ageInDays !== this.day) this.windows.changed();
    this.day = ageInDays;
    this.windows.tick(now);
  }
}
