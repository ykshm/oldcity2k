// What happened in the city: short messages over the map, and a list of them.
import { cardOf } from './catalog';
import { button, element, money } from './dom';
import { Shape, type CityEvent, type Engine, type Status, type Tool } from './engine';
import { disasterEnded, disasterStarted, INFO_TITLES, MILESTONES, ordinanceName, SHOW_PLACE, TOLD, TOPICS } from './info-texts';
import type { InfoPage } from './info';
import { isDesk } from './screen';
import type { Interface } from './ui';
import { buildingName } from './words';

const MOST = 100;
/** Messages that wait for the end of another message or a sheet: the most, and how long. */
const MOST_WAITING = 4;
const LONGEST_WAIT = 20000;
const SHORT_MS = 3500;
/** Time enough to press the button. */
const LONG_MS = 6000;
const [DAYS_PER_YEAR, DAYS_PER_MONTH] = [300, 25];
/** The argument of the story of an old plant is its building and this. */
const PLANT = 0x37;
/** A plant older than this gave way. */
const OLDEST_PLANT = 50;
/** The notice of an edit that the tree friends protest against. */
export const PROTEST = 28;

export interface NewsEntry {
  year: number;
  month: number;
  text: string;
  /** The tile, or -1. */
  x: number;
  y: number;
  /** The value of the city that it tells about, with + for a good state and - for a bad one. */
  topic?: string;
}

interface Place {
  x: number;
  y: number;
}
/** A shortage of power is news again when the months before had none, or when it is far larger than theirs. */
const QUIET_DAYS = 3 * DAYS_PER_MONTH;
const larger = (tiles: number): number => 2 * tiles + 10;
/** The topic of its entries: this, and the tiles that the plants could not supply. */
const POWER = 'power';
const STORM = 'storm';
const NOWHERE: Place = { x: -1, y: -1 };

export interface NewsActions {
  status(): Status;
  look(x: number, y: number): void;
  /** Nothing may cover the map now. */
  busy(): boolean;
  /** The list changed. */
  changed(): void;
}

export class News {
  /** The oldest first. */
  entries: NewsEntry[] = [];
  private waiting: { entry: NewsEntry; since: number }[] = [];
  /** The ordinances that were on: the council also starts one that already is. */
  private ordinances: boolean[] = [];
  /** The advice of the city that the player knows. */
  private advice = 0;
  /** The shortages of power of the last months. */
  private shortages: { day: number; lacking: number }[] = [];

  constructor(
    private readonly engine: Engine,
    private readonly ui: Interface,
    private readonly actions: NewsActions,
  ) {}

  /** Another city is open. */
  open(entries: NewsEntry[]): void {
    this.entries = entries.slice(-MOST);
    this.waiting = [];
    this.remember();
    const { advice, ageInDays, year, month } = this.engine.status();
    const last = (name: string): NewsEntry | undefined => this.entries.filter(({ topic }) => topic?.startsWith(name)).pop();
    this.advice = last(STORM)?.topic === STORM + advice ? advice : 0;
    const known = last(POWER);
    const recent = known !== undefined && (year - known.year) * 12 + month - known.month <= 12;
    this.shortages = recent ? [{ day: ageInDays, lacking: Number(known.topic!.slice(POWER.length)) }] : [];
  }

  /** The map turned. The buttons that already show read the place when a finger presses them. */
  turned(place: (before: Place) => Place): void {
    for (const entry of this.entries) if (entry.x >= 0) Object.assign(entry, place(entry));
  }

  /** The player changed the ordinances, or a month passed. */
  remember(): void {
    this.ordinances = this.engine.ordinances().items.map(({ enabled }) => enabled);
  }

  /** Each frame: what `events()` gave, and the next message. */
  take(events: CityEvent[], now: number): void {
    this.warn();
    if (events.length > 0) this.read(events);
    const { ui, waiting } = this;
    if (waiting.length === 0 || ui.toastShown || (ui.sheetOpen && !isDesk()) || this.actions.busy()) return;
    const { entry, since } = waiting.shift()!;
    if (now - since > LONGEST_WAIT) return;
    const { text } = entry;
    if (entry.x < 0) ui.toast(text, SHORT_MS);
    else ui.toast(text, LONG_MS, { label: SHOW_PLACE, run: () => this.actions.look(entry.x, entry.y) });
  }

  /** A storm is told when its warning begins, not in each month of it. */
  private warn(): void {
    const { advice, ageInDays } = this.actions.status();
    if (advice === this.advice) return;
    this.advice = advice;
    const text = TOLD.weather[advice];
    if (text) this.tell(ageInDays, text, NOWHERE, { topic: STORM + advice });
  }

  private shortage(day: number, lacking: number, tiles: number, place: Place): void {
    this.shortages = this.shortages.filter((before) => day - before.day <= QUIET_DAYS);
    const most = Math.max(0, ...this.shortages.map((before) => before.lacking));
    if (this.shortages.length === 0 || lacking >= larger(most)) this.tell(day, TOLD.dark(tiles.toLocaleString('en-US')), place, { topic: POWER + lacking });
    this.shortages.push({ day, lacking });
  }

  private read(events: CityEvent[]): void {
    const centers = events.filter((event) => event.kind === 'center');
    let tools: Tool[] | null = null;
    for (const event of events) {
      if (event.kind === 'disasterStart') this.tell(event.day, disasterStarted(event.disaster), event, { first: true });
      else if (event.kind === 'disasterEnd') this.tell(event.day, disasterEnded(event.disaster));
      else if (event.kind === 'powerShortage') this.shortage(event.day, event.lacking, event.tiles, event);
      else if (event.kind === 'notice') this.notice(event.day, event.id, event.amount);
      else if (event.kind === 'tool') {
        tools ??= this.engine.tools();
        const name = cardOf(event.tool).name;
        // a line and an area are not one building
        const building = tools.find(({ tool }) => tool === event.tool)?.shape === Shape.point;
        this.tell(event.day, building ? TOLD.built(name) : TOLD.usable(name));
      } else if (event.kind === 'news') {
        // the place of a bridge is the tile that the city wants to show then
        if (event.story === 39) this.tell(event.day, TOLD.bridge, centers.shift());
        else this.story(event);
      }
    }
  }

  private notice(day: number, id: number, amount: number): void {
    if (id === 119) this.tell(day, TOLD.guard);
    // the page of the question just told it
    else if (TOLD.bases[id]) this.tell(day, TOLD.bases[id], NOWHERE, { silent: true });
    else if (id === 284) this.tell(day, TOLD.approval);
    else if (id === 292) this.tell(day, TOLD.automatic(money(amount)));
    else if (id === 529) this.tell(day, TOLD.launch(money(amount)));
    else if (id === 530) this.tell(day, TOLD.launched);
  }

  private story({ day, story, argument, x, y }: { day: number; story: number; argument: number } & Place): void {
    const { engine } = this;
    if (story === 3 && MILESTONES[argument]) this.tell(day, TOLD.milestone(MILESTONES[argument].toLocaleString('en-US')));
    else if (story === 9) this.tell(day, TOLD.rateUp(argument));
    else if (story === 10) this.tell(day, TOLD.rateDown(argument));
    else if (story === 36) this.plant(day, buildingName(argument - PLANT), { x, y });
    else if (story === 37) this.tell(day, TOLD.prison);
    else if (story === 41) {
      if (!this.ordinances[argument]) this.tell(day, TOLD.ordinance(ordinanceName(argument)));
      this.remember();
    }
    for (const [name, { graph, bad, good, least = -Infinity, texts }] of Object.entries(TOPICS)) {
      if (story !== bad && story !== good) continue;
      const value = engine.graphs()[graph]!.year[0]!;
      const last = this.entries.filter(({ topic }) => topic?.startsWith(name)).pop()?.topic;
      // the city tells these by chance in any month: tell only a change
      if (story === bad && value >= least && last !== `${name}-`) this.tell(day, texts[0](value), NOWHERE, { topic: `${name}-` });
      if (story === good && last === `${name}-`) this.tell(day, texts[1](value), NOWHERE, { topic: `${name}+` });
    }
  }

  /** A plant tells it each year from 49 years on, and gives way after 50. */
  private plant(day: number, name: string, place: Place): void {
    const age = place.x < 0 ? Infinity : this.engine.query(place.x, place.y).stat0;
    if (age <= OLDEST_PLANT && age > 0) this.tell(day, TOLD.oldPlant(name, age), place);
    else this.tell(day, this.engine.emergency().disastersOff ? TOLD.replacedPlant(name) : TOLD.brokenPlant(name), place);
  }

  /** The edit of the player led to a protest. The message of the edit tells it already. */
  protest(place: Place = NOWHERE): void {
    this.tell(this.actions.status().ageInDays, TOLD.protest, place, { silent: true });
  }

  private tell(day: number, text: string, { x, y }: Place = NOWHERE, { silent = false, first = false, topic }: { silent?: boolean; first?: boolean; topic?: string } = {}): void {
    const { year, ageInDays } = this.actions.status();
    const age = Math.floor(day / DAYS_PER_YEAR) - Math.floor(ageInDays / DAYS_PER_YEAR);
    const entry: NewsEntry = { year: year + age, month: Math.floor((day % DAYS_PER_YEAR) / DAYS_PER_MONTH) + 1, text, x, y, ...(topic && { topic }) };
    const same = (other: NewsEntry): boolean => other.text === text && other.year === entry.year && other.month === entry.month && other.x === x && other.y === y;
    if (this.entries.slice(-10).some(same)) return;
    this.entries = [...this.entries, entry].slice(-MOST);
    this.actions.changed();
    if (silent) return;
    const item = { entry, since: performance.now() };
    if (first) {
      this.waiting.unshift(item);
      this.ui.toast('');
    } else this.waiting.push(item);
    this.waiting.length = Math.min(this.waiting.length, MOST_WAITING);
  }
}

export const newsPage: InfoPage = {
  id: 'news',
  title: INFO_TITLES.news,
  icon: 'news',
  open: (place) => {
    const body = element('div', 'stack');
    const [empty, list, note] = [element('p', 'note', TOLD.empty), element('ul', 'rows news'), element('p', 'note', TOLD.note)];
    const rows = new Map<NewsEntry, HTMLElement>();
    const rowOf = (entry: NewsEntry): HTMLElement => {
      const { year, month, text } = entry;
      const row = element('li', '', `<span><small>${year}年${month}月</small><b>${text}</b></span>`);
      if (entry.x >= 0) row.append(button('ghost', SHOW_PLACE, '', () => place.look(entry.x, entry.y)));
      return row;
    };
    let known: NewsEntry[] | null = null;
    /** Add what is new. The other rows stay, with the press on them. */
    const update = (): void => {
      const { entries } = place.news;
      if (entries === known) return;
      known = entries;
      for (const entry of entries) {
        if (rows.has(entry)) continue;
        rows.set(entry, rowOf(entry));
        list.prepend(rows.get(entry)!);
      }
      for (const [entry, row] of rows) {
        if (entries.includes(entry)) continue;
        row.remove();
        rows.delete(entry);
      }
      if (entries.length === 0) body.replaceChildren(empty);
      else if (!list.parentElement) body.replaceChildren(list, note);
    };
    update();
    place.show(INFO_TITLES.news, body, isDesk() ? { refresh: update } : {});
  },
};
