// What is on a tile: the contents of the sheet or the window that tells it, and the windows of the
// screen for a mouse. Several of them can be open.
import { button, element } from './dom';
import type { Engine, FacilityName, Place, Query, Stadium } from './engine';
import type { Pictures } from './pictures';
import { NAMES } from './texts';
import { landUseBody, queryBody } from './toolbox';
import type { Windows } from './windows';
import { CITY_HALL, LAND_PAGE, placeName } from './words';

interface Facts {
  query: Query;
  name: FacilityName | null;
  stadium: Stadium | null;
}
export interface QueryActions {
  rename(): void;
  team(): void;
  landUse(): void;
}

export const readQuery = (engine: Engine, { x, y }: Place): Facts => ({ query: engine.query(x, y), name: engine.facilityName(x, y), stadium: engine.stadium(x, y) });

/** The title, the facts, and the buttons of a query. */
export function queryParts({ query, name, stadium }: Facts, pictures: Pictures, actions: QueryActions): { title: string; body: HTMLElement; aside: HTMLElement | undefined; foot: HTMLElement | undefined } {
  const aside = name ? button('ghost', NAMES.rename, '', () => actions.rename()) : undefined;
  const action = stadium?.waits
    ? button('primary', NAMES.chooseTeam, '', () => actions.team())
    : query.facility && query.building === CITY_HALL
      ? button('ghost', LAND_PAGE.title, '', () => actions.landUse())
      : undefined;
  const foot = action && element('div', 'pair one');
  foot?.append(action!);
  return { title: placeName(query), body: queryBody(query, pictures, name, stadium), aside, foot };
}

type Parts = ReturnType<typeof queryParts>;

const KIND = 'query';
const WIDTH = 400;
/** One more takes the place of the one that is farthest back. */
const MOST = 4;

export class Queries {
  private readonly places = new Map<string, Place>();
  private count = 0;

  constructor(
    private readonly engine: Engine,
    private readonly pictures: Pictures,
    private readonly windows: Windows,
    private readonly actions: { rename(place: Place): void; team(place: Place): void },
  ) {}

  /** Open a window about a tile, or bring the one about the same place to the front. */
  open(place: Place, avoid?: readonly [number, number]): void {
    const facts = readQuery(this.engine, place);
    const open = this.keys;
    const known = open.find((key) => {
      const other = this.places.get(key)!;
      return (other.x === place.x && other.y === place.y) || (facts.name !== null && this.engine.facilityName(other.x, other.y)?.label === facts.name.label);
    });
    if (known) return this.windows.front(known);
    if (open.length >= MOST) this.windows.close(open.at(-1)!);
    const key = `${KIND}-${++this.count}`;
    this.places.set(key, { ...place });
    this.show(key, facts, { avoid });
  }

  /** The keys of the windows, the front one first. */
  private get keys(): string[] {
    const open = this.windows.list.map(({ key }) => key).filter((key) => this.places.has(key));
    for (const key of this.places.keys()) if (!open.includes(key)) this.places.delete(key);
    return open;
  }

  /** The tile of the front one, or nothing. */
  get front(): Place | null {
    const [key] = this.keys;
    return key ? this.places.get(key)! : null;
  }

  turned(turn: (before: Place) => Place): void {
    for (const place of this.places.values()) Object.assign(place, turn(place));
  }

  private show(key: string, facts: Facts, { avoid, before }: { avoid?: readonly [number, number] | undefined; before?: Pick<Parts, 'aside' | 'foot'> | null } = {}): void {
    const place = this.places.get(key)!;
    const shown = JSON.stringify(facts);
    const buttons = ({ query, name, stadium }: Facts): string => [name !== null, stadium?.waits, query.building === CITY_HALL].join();
    const made = queryParts(facts, this.pictures, { rename: () => this.actions.rename(place), team: () => this.actions.team(place), landUse: () => this.landUse(key) });
    const { aside, foot } = before ?? made;
    const refresh = (): void => {
      const now = readQuery(this.engine, place);
      if (JSON.stringify(now) !== shown) this.show(key, now, { before: buttons(now) === buttons(facts) ? { aside, foot } : null });
    };
    this.windows.show(key, made.title, made.body, { aside, foot, kind: KIND, width: WIDTH, refresh, avoid, quiet: before !== undefined });
  }

  /** The table of the city hall, in its window. */
  private landUse(key: string): void {
    const body = element('div', 'stack');
    const refresh = (): void => body.replaceChildren(...landUseBody(this.engine.landUse()).childNodes);
    refresh();
    this.windows.show(key, LAND_PAGE.title, body, { kind: KIND, width: WIDTH, refresh, back: () => this.show(key, readQuery(this.engine, this.places.get(key)!)) });
  }
}
