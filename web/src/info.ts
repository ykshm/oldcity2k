// The info sheet: a list of pages, each in the same sheet with an arrow back.
//
// To add a page, write a file that exports an `InfoPage`, and put it into
// `INFO_PAGES` below. docs/web-port/stage4.md
// explains it.
import { budgetPage } from './budget';
import { mapsPage } from './datamaps';
import { disastersPage } from './disasters';
import { button, element } from './dom';
import type { Engine, Place, Status } from './engine';
import { bondsPage, ordinancesPage } from './finance';
import { graphsPage } from './graphs';
import type { HelpBoard } from './help';
import { icon, type IconName } from './icons';
import { ADVICE, INFO_TITLES, WANTED } from './info-texts';
import { newsPage, type News } from './news';
import { STOPS } from './desk-texts';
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

export class Info {
  private pageId = '';
  private refresh: (() => void) | undefined;
  private follow: (() => void) | undefined;

  constructor(
    private readonly ui: Interface,
    private readonly tools: InfoTools,
  ) {}

  /** The list of the pages. */
  open(): void {
    const body = element('div', 'stack');
    const weather = weatherLine(this.tools.engine);
    body.append(weather.line);
    const wanted = ADVICE[this.tools.status().advice];
    if (wanted) body.append(element('p', 'wanted', `${WANTED}<b>${wanted}</b>`));
    const grid = element('div', 'menu-grid');
    grid.append(
      ...INFO_PAGES.map((page) => {
        const entry = button('menu-entry', `${icon(page.icon, 22)}<span>${page.title}</span>`, '', () => page.open(this.place(false, () => this.open(), page.id)));
        entry.dataset.page = page.id;
        return entry;
      }),
    );
    body.append(grid);
    this.pageId = '';
    this.refresh = undefined;
    // it changes on a day in the middle of the month
    this.follow = weather.update;
    this.ui.openSheet(INFO, INFO, body, { roomy: true });
  }

  /** What the pages get. The pages of a question stay until its answer. */
  place(asks: boolean, before?: () => void, id = ''): InfoPlace {
    const { ui } = this;
    return {
      ...this.tools,
      show: (title, body, { back = before, foot, beside, refresh, tick } = {}) => {
        const aside = isDesk() && !asks && STOPPING.includes(id) ? element('small', 'stops', STOPS) : undefined;
        ui.openSheet(asks ? QUESTION_KEY : INFO, title, body, { back, foot, fixed: asks, roomy: !beside, beside, aside });
        this.pageId = id;
        this.refresh = refresh;
        this.follow = tick;
      },
      go: (id, back) => INFO_PAGES.find((page) => page.id === id)!.open(this.place(asks, back, id)),
      say: (text) => ui.toast(text),
      explain: (board) => ui.openBoard(board),
      close: () => ui.closeSheet(),
    };
  }

  /** Open a page at once. Its arrow goes to the list. */
  page(id: InfoPage['id']): void {
    this.place(false).go(id, () => this.open());
  }

  /** The id of the page that shows, or nothing. */
  get current(): string {
    return this.ui.sheetOpen === INFO ? this.pageId : '';
  }

  /** On the screen for a mouse, this page stops the time. */
  get stops(): boolean {
    return isDesk() && STOPPING.includes(this.current);
  }

  private get shown(): boolean {
    return this.ui.sheetOpen === INFO || this.ui.sheetOpen === QUESTION_KEY;
  }

  month(): void {
    if (this.shown) this.refresh?.();
  }

  /** Runs in each frame. */
  tick(): void {
    if (this.shown) this.follow?.();
  }
}
