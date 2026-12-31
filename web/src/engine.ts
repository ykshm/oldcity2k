// The typed side of native/web/src/exports.rs. Every value crosses as a number;
// bytes cross through linear memory.

interface Exports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  rs_init(): void;
  rs_alloc(length: number): number;
  rs_free(pointer: number, length: number): void;
  rs_error_ptr(): number;
  rs_error_len(): number;
  rs_graphics_decode(pointer: number, length: number): number;
  rs_graphics_derive(): number;
  rs_animations_decode(pointer: number, length: number, first: number, count: number): number;
  rs_city_open(pointer: number, length: number, seed: number): number;
  rs_city_resume(pointer: number, length: number, state: number, stateLength: number, seed: number): number;
  rs_city_summary(pointer: number, length: number): number;
  rs_city_save(): number;
  rs_state_save(): number;
  rs_file_ptr(): number;
  rs_file_len(): number;
  rs_advance(delta: number, now: number): number;
  rs_set_speed(speed: number): number;
  rs_answer(accept: number): number;
  rs_question(): number;
  rs_budget(rates: number, length: number): number;
  rs_budget_months(rates: number, length: number): number;
  rs_budget_set(rates: number, length: number, automatic: number): number;
  rs_budget_answer(rates: number, length: number, automatic: number): number;
  rs_ordinances(): number;
  rs_ordinance_set(ordinance: number, enabled: number): number;
  rs_bonds(): number;
  rs_bond_change(issue: number): number;
  rs_graphs(): number;
  rs_population(): number;
  rs_industries(): number;
  rs_industry_tax(industry: number, rate: number): number;
  rs_land_use(): number;
  rs_neighbors(): number;
  rs_weather(): number;
  rs_map(kind: number): number;
  rs_map_ptr(): number;
  rs_map_len(): number;
  rs_emergency(): number;
  rs_disaster_start(disaster: number, x: number, y: number): number;
  rs_disasters_allow(allow: number): number;
  rs_unit_send(kind: number, x: number, y: number): number;
  rs_units_recall(): number;
  rs_events(): number;
  rs_new_terrain(ocean: number, river: number, hills: number, water: number, trees: number, seed: number): number;
  rs_new_picture(view: number): number;
  rs_new_found(difficulty: number, year: number, name: number, nameLength: number, mayor: number, mayorLength: number): number;
  rs_new_cancel(): void;
  rs_status(): number;
  rs_city_center(): number;
  rs_tools(): number;
  rs_plan(tool: number, ...rest: PlanArguments): number;
  rs_build(tool: number, ...rest: PlanArguments): number;
  rs_tiles_ptr(): number;
  rs_tiles_len(): number;
  rs_tiles_corners(): number;
  rs_sprite(id: number): number;
  rs_can_undo(): number;
  rs_undo(): number;
  rs_query(x: number, y: number): number;
  rs_turn(counterClockwise: number): number;
  rs_signs(): number;
  rs_sign(x: number, y: number): number;
  rs_sign_set(x: number, y: number, text: number, textLength: number): number;
  rs_name(x: number, y: number): number;
  rs_name_set(x: number, y: number, text: number, textLength: number): number;
  rs_stadium(x: number, y: number): number;
  rs_stadium_team(x: number, y: number, team: number, name: number, nameLength: number): number;
  rs_numbers_ptr(): number;
  rs_numbers_len(): number;
  rs_view_width(view: number): number;
  rs_view_height(view: number): number;
  rs_view_open(view: number): number;
  rs_view_close(view: number): void;
  rs_underground(underground: number): number;
  rs_view_sync(view: number, region: number, phase: number, vehicles: number): number;
  rs_view_effects(view: number, region: number, now: number): number;
  rs_regions_ptr(): number;
  rs_regions_len(): number;
  rs_view_animated(view: number, region: number, x: number, y: number, width: number, height: number): number;
  rs_view_paint(view: number, x: number, y: number, width: number, height: number, frame: number): number;
  rs_pixels_ptr(): number;
  rs_pixels_len(): number;
  rs_tile_at(x: number, y: number): number;
  rs_tile_corners(x: number, y: number): number;
  rs_export_open(view: number): number;
  rs_export_rows(top: number, rows: number): number;
  rs_land_open(): number;
  rs_land_close(keep: number): number;
  rs_land_facts(): number;
  rs_land_tools(): number;
  rs_land_edit(build: number, ...edit: LandArguments): number;
  rs_hide(parts: number): void;
  rs_connections(): number;
}

// x0, y0, x1, y1, bridge, connection, underground, stairs
type PlanArguments = [number, number, number, number, number, number, number, number];

export type Bytes = ArrayBuffer | Uint8Array<ArrayBuffer>;

/** The graphics sizes: 0 small, 1 medium, 2 large. One large pixel is 0.25, 0.5 or 1 pixel. */
export type View = 0 | 1 | 2;

export const Speed = { pause: 1, turtle: 2, llama: 3, cheetah: 4, swallow: 5 } as const;
export type Speed = (typeof Speed)[keyof typeof Speed];

/** What stops the clock until `answer`. */
export const Question = { none: 0, annualBudget: 1, militaryOffer: 2, militaryNotice: 3, end: 4 } as const;

// the order of Game::status in native/web/src/game.rs
const STATUS = [
  'year',
  'month',
  'day',
  'ageInDays',
  'funds',
  'population',
  'speed',
  'edge',
  'rotation',
  'question',
  'disaster',
  'ended',
  'automaticBudget',
  'baseTicks',
  'days',
  'disasterTicks',
  'demandHomes',
  'demandCommerce',
  'demandIndustry',
  'advice',
] as const;
export type Status = Record<(typeof STATUS)[number], number>;

// docs/web-port/stage4.md explains the numbers of the events, the advice, and a new city

// The kinds and values of native/web/src/events.rs. `day` is the age of the city.
const EVENTS = {
  1: ['notice', 'id', 'amount'],
  2: ['news', 'story', 'argument', 'x', 'y'],
  3: ['sound', 'id', 'plays', 'thing', 'x', 'y'],
  4: ['effect', 'type', 'x', 'y', 'sprite', 'offsetX', 'offsetY', 'flip', 'frame', 'altitude', 'frames', 'frameMs', 'distance', 'depthX', 'depthY'],
  5: ['center', 'x', 'y'],
  6: ['newspaper', 'paper'],
  7: ['gameOver', 'reason', 'funds', 'sound'],
  8: ['disasterSlowed'],
  9: ['month', 'year', 'month'],
  10: ['question', 'question'],
  11: ['disasterStart', 'disaster', 'x', 'y'],
  12: ['disasterEnd', 'disaster'],
  13: ['tool', 'tool'],
  14: ['powerShortage', 'lacking', 'tiles', 'x', 'y'],
} as const;
type Events = typeof EVENTS;
type EventOf<Row> = Row extends readonly [infer Kind, ...infer Names extends string[]]
  ? { kind: Kind; day: number } & Record<Names[number], number>
  : never;
/** What happened in the city. `kind` tells which values it has. */
export type CityEvent = { [Key in keyof Events]: EventOf<Events[Key]> }[keyof Events];

/** The `type` of an effect event. All but an earthquake have pictures, which `effects` shows. */
export const EffectType = { dust: 0, earthquake: 1, launchFire: 2, launch: 3 } as const;

export const GameOver = { bankruptcy: 1, won: 2, lost: 3 } as const;

// the order of Game::question_facts in native/web/src/game.rs
const QUESTION = ['question', 'reason', 'base', 'x', 'y', 'width', 'height', 'population', 'funds'] as const;
/** What the question of `status()` is about. */
export type QuestionFacts = Record<(typeof QUESTION)[number], number>;

export const MilitaryBase = { noSite: 1, army: 2, airForce: 3, navy: 4, missiles: 5 } as const;

/** The order of the sixteen budget items, and of the rates. */
export const BUDGET_ITEMS = [
  'homesTax',
  'commerceTax',
  'industryTax',
  'ordinances',
  'bonds',
  'police',
  'fire',
  'health',
  'schools',
  'colleges',
  'roads',
  'highways',
  'bridges',
  'rails',
  'subways',
  'tunnels',
] as const;
export type BudgetItemName = (typeof BUDGET_ITEMS)[number];
/** The highest rate of the first three items. The fundings go to 100, and the
 * ordinances and the bonds have no rate that the player sets. */
export const HIGHEST_TAX = 22;
export const HIGHEST_INDUSTRY_TAX = 20;

// the order of finance::report in native/web/src/finance.rs
const BUDGET = ['automatic', 'yearEnd', 'months', 'funds', 'yearToDate', 'estimate', 'settledFunds'] as const;
const BUDGET_ITEM = ['base', 'rate', 'yearToDate', 'estimate'] as const;
export type BudgetItem = Record<(typeof BUDGET_ITEM)[number], number>;
/** The dollars of the year. Income is positive and spending negative. */
export interface Budget extends Record<(typeof BUDGET)[number], number> {
  items: Record<BudgetItemName, BudgetItem>;
}
const BUDGET_MONTH = ['base', 'rate', 'amount'] as const;
export type BudgetMonth = Record<(typeof BUDGET_MONTH)[number], number>;

// the order of finance::ordinance_list
const ORDINANCES = ['yearly', 'yearToDate', 'estimate'] as const;
export interface Ordinances extends Record<(typeof ORDINANCES)[number], number> {
  /** `yearly` is what the ordinance brings or costs in a year, on or off. */
  items: { enabled: boolean; yearly: number }[];
}

// the order of finance::bond_list
const BONDS = ['count', 'averageRate', 'yearlyInterest', 'offeredRate', 'credit', 'cityValue', 'issueRefusal', 'repayRefusal', 'amount'] as const;
export interface Bonds extends Record<(typeof BONDS)[number], number> {
  /** The rate of each bond in percent, the oldest first. */
  rates: number[];
}
export const BondRefusal = { none: 0, credit: 1, mostBonds: 2, noBonds: 3, funds: 4 } as const;

/** The order of the sixteen graphs. */
export const GRAPHS = [
  'citySize',
  'residents',
  'commerce',
  'industry',
  'traffic',
  'pollution',
  'landValue',
  'crime',
  'power',
  'water',
  'health',
  'education',
  'unemployment',
  'nationalProduct',
  'nationalPopulation',
  'federalRate',
] as const;
/** The newest value comes first. */
export interface Graph {
  /** 12 months */
  year: number[];
  /** 20 half years */
  decade: number[];
  /** 20 steps of five years */
  century: number[];
}
const GRAPH_VALUES = 52;

// the order of statistics::population in native/web/src/statistics.rs
const POPULATION = ['zones', 'arcologies', 'workforcePercent', 'workforceLifeExpectancy', 'workforceEducation'] as const;
const COHORT = ['residents', 'lifeExpectancy', 'education'] as const;
export interface Population extends Record<(typeof POPULATION)[number], number> {
  /** The ages 0 to 4, 5 to 9, and so on to 95. */
  cohorts: Record<(typeof COHORT)[number], number>[];
}

const INDUSTRY = ['share', 'tax', 'demand'] as const;
export interface Industries {
  /** The budget rate of all industry. The tax of one industry adds to it. */
  taxRate: number;
  items: Record<(typeof INDUSTRY)[number], number>[];
}

const LAND_USE = ['tiles', 'percent'] as const;
export type LandUse = Record<(typeof LAND_USE)[number], number>;

const NEIGHBOR = ['side', 'name', 'population', 'value'] as const;
export interface Neighbors {
  /** In thousands. */
  nationalPopulation: number;
  /** `name` is a number, or 0 for the ocean. The sides are 0 high x, 1 high y, 2 low x, 3 low y. */
  cities: Record<(typeof NEIGHBOR)[number], number>[];
}

/** The data maps. docs/web-port/stage4.md lists their values. */
export const DataMap = {
  structures: 0,
  zones: 1,
  roads: 2,
  rails: 3,
  traffic: 4,
  power: 5,
  water: 6,
  density: 7,
  growth: 8,
  crime: 9,
  policePower: 10,
  policeStations: 11,
  pollution: 12,
  landValue: 13,
  firePower: 14,
  fireStations: 15,
  schools: 16,
  colleges: 17,
} as const;
export type DataMap = (typeof DataMap)[keyof typeof DataMap];

export const Unit = { police: 0, fire: 1, military: 2 } as const;
export type Unit = (typeof Unit)[keyof typeof Unit];
// the order of emergency::status in native/web/src/emergency.rs
const EMERGENCY = [
  'disaster',
  'x',
  'y',
  'disastersOff',
  'canSend',
  'nationalGuard',
  'police',
  'policeSent',
  'fire',
  'fireSent',
  'military',
  'militarySent',
] as const;
export interface Emergency extends Record<(typeof EMERGENCY)[number], number> {
  /** The units on the map. */
  units: { kind: number; x: number; y: number }[];
}
export interface Sending {
  /** Why the unit does not go, as the reason of a plan, or 0. */
  reason: number;
  /** The number of the unit, from 1. */
  unit: number;
  count: number;
  sounds: number[];
}

// the order of save::summary in native/web/src/save.rs
const SUMMARY = ['year', 'month', 'population', 'funds', 'difficulty', 'inDisaster', 'scenario'] as const;
/** What a list of saves shows. The name has only the characters of the file. */
export interface CitySummary extends Record<(typeof SUMMARY)[number], number> {
  name: string;
}

/** A saved city: the file, which other programs also read, and what it has no
 * place for, such as a running disaster. */
export interface Save {
  city: Uint8Array<ArrayBuffer>;
  state: Uint8Array<ArrayBuffer>;
}

/** The settings of the original. Hills, water and trees are 0 to 47. */
export interface TerrainOptions {
  ocean: boolean;
  river: boolean;
  hills: number;
  water: number;
  trees: number;
}
export const DEFAULT_TERRAIN: Readonly<TerrainOptions> = { ocean: false, river: true, hills: 12, water: 5, trees: 15 };
export const LARGEST_SLIDER = 47;

// the order of Draft::numbers in native/web/src/founding.rs
const TERRAIN = ['waterTiles', 'treeTiles', 'lowest', 'highest', 'hasOcean', 'hasRiver', 'waterLevel'] as const;
export type TerrainFacts = Record<(typeof TERRAIN)[number], number>;

export const Difficulty = { easy: 1, medium: 2, hard: 3 } as const;
export type Difficulty = (typeof Difficulty)[keyof typeof Difficulty];
export const STARTING_YEARS = [1900, 1950, 2000, 2050] as const;

export interface Founding {
  difficulty: Difficulty;
  year: (typeof STARTING_YEARS)[number];
  /** The file keeps only ASCII characters, and "New City" when there are none. */
  name: string;
  mayor: string;
}

// docs/web-port/stage3.md explains the numbers of the tools, plans and queries

/** How the player selects tiles. */
export const Shape = { point: 0, line: 1, area: 2 } as const;

// the order of tools::list in native/web/src/tools.rs
const TOOL = ['tool', 'group', 'shape', 'size', 'cost', 'available', 'underground', 'output'] as const;
/** `size` is the width in tiles, `cost` the cost of one tile or building, and
 * `output` the megawatts of a power plant, or 0. */
export type Tool = Record<(typeof TOOL)[number], number>;

export interface Place {
  x: number;
  y: number;
}

/** The answers to the questions of an earlier plan of the same edit. */
export interface Answers {
  bridge?: number;
  connection?: number;
  /** The bulldozer clears the pipes and subways. */
  underground?: boolean;
  /** A line takes the steps of the original route and may stop early. The page does not need it. */
  stairs?: boolean;
}

export const PlanState = { refused: 0, ready: 1, question: 2 } as const;
export const PlanQuestion = { none: 0, bridge: 1, connection: 2 } as const;
export const Mark = { refused: 0, placed: 1, reused: 2, affected: 3 } as const;

// the order of Plan::numbers in native/web/src/tools.rs
const PLAN = [
  'state',
  'reason',
  'question',
  'notice',
  'cost',
  'funds',
  'placed',
  'refused',
  'affected',
  'residents',
  'span',
  'optionCount',
] as const;
export interface PlanTile extends Place {
  mark: number;
  reason: number;
  value: number;
}
export interface Plan extends Record<(typeof PLAN)[number], number> {
  /** The answers to `question`, with the cost of the whole edit. */
  options: { answer: number; cost: number }[];
  sounds: number[];
  tiles: PlanTile[];
}

// the order of query::inspect in native/web/src/query.rs
const QUERY = [
  'facility',
  'building',
  'ground',
  'zone',
  'showsTraffic',
  'traffic',
  'altitude',
  'isDepth',
  'showsLandValue',
  'landValue',
  'crime',
  'crimeLevel',
  'pollution',
  'pollutionLevel',
  'showsUtilities',
  'powered',
  'watered',
  'waterGallons',
  'facilityType',
  'facilityBuilding',
  'stat0',
  'stat1',
  'stat2',
  'stat3',
  'undergroundTile',
  'thing',
] as const;
export interface Query extends Record<(typeof QUERY)[number], number> {
  sounds: number[];
}

/** The frames of all animations in one second. */
export const FRAMES_PER_SECOND = 8;

/** The most characters of a sign, a facility name and a team name. */
export const MOST_LETTERS = 23;

/** A sign on the map. `left` and `top` are the middle of the tile's surface in large pixels. */
export interface Sign extends Place {
  label: number;
  left: number;
  top: number;
  text: string;
}

/** Where a sign can stand: `reason` is 0, or the number of a refusal as in `Plan`. */
export interface SignSite {
  reason: number;
  /** The label of the sign that stands there, or 0. */
  label: number;
  text: string;
}

export interface FacilityName {
  label: number;
  /** False with the first name, which the original gives in English. */
  named: boolean;
  text: string;
}

/** A stadium: whether it waits for its team, and for each of the five games
 * whether a team is free, and its saved name. */
export interface Stadium {
  waits: boolean;
  teams: { free: boolean; name: string }[];
}

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

// docs/web-port/stage6-rust.md explains the terrain editor, the hidden parts and the connections

/** The tools of the terrain editor, by their number. */
export const LandTool = {
  raise: 2,
  lower: 3,
  stretch: 5,
  level: 1,
  raiseSea: 6,
  lowerSea: 7,
  water: 13,
  stream: 14,
  trees: 12,
  forest: 15,
} as const;
/** How the player selects tiles for them, beside those of `Shape`. */
export const WHOLE_MAP = 3;

// the order of landscape::list in native/web/src/landscape.rs
const LAND_TOOL = ['tool', 'shape', 'brush', 'widestBrush', 'mostLevels', 'hasDensity'] as const;
/** `brush` is the first width of the brush, or 0 for a tool without one. */
export type LandToolFacts = Record<(typeof LAND_TOOL)[number], number>;

/** What a tool of the terrain editor reads beside its places. */
export interface LandOptions {
  /** The width of a brush that goes from the start to the finish, or 0 for the rectangle between them. */
  brush?: number;
  round?: boolean;
  /** How far a stretch moves the ground: -31 to 31. */
  levels?: number;
  /** How dense a forest gets, in percent: 50 to 150. */
  density?: number;
}
export interface LandPlan extends Plan {
  /** The sea level after the edit. */
  seaLevel: number;
  /** How far a stretch moves the ground, which can be less than it was asked. */
  levels: number;
}
type LandArguments = [number, number, number, number, number, number, number, number, number];

/** The parts of the ground that `hide` takes away. With `zonedBuildings` a building in a zone shows the zone. */
export const HIDE = { buildings: 1, networks: 2, water: 4, trees: 8, zonedBuildings: 16 } as const;

// the order of rs_connections
const CONNECTION = ['x', 'y', 'left', 'top', 'side', 'name', 'digit'] as const;
/** A sign at a connection to a neighbor city. `left` and `top` are as those of `Sign`, and `side`
 * and `name` as those of `neighbors()`. The original writes the name and then `digit`. */
export type ConnectionSign = Record<(typeof CONNECTION)[number], number>;

export class Engine {
  private readonly wasm: Exports;

  private constructor(
    instance: WebAssembly.Instance,
    private readonly module: WebAssembly.Module,
  ) {
    this.wasm = instance.exports as Exports;
    this.wasm.rs_init();
  }

  static async load(url: string): Promise<Engine> {
    const { instance, module } = await WebAssembly.instantiateStreaming(fetch(url));
    return new Engine(instance, module);
  }

  /** A new engine with a memory of its own: no city, and no graphics. */
  async another(): Promise<Engine> {
    return new Engine(await WebAssembly.instantiate(this.module), this.module);
  }

  /** The linear memory, which only grows. */
  get memoryBytes(): number {
    return this.wasm.memory.buffer.byteLength;
  }

  decodeGraphics(bundle: Bytes): void {
    this.withBytes(bundle, (pointer, length) => this.wasm.rs_graphics_decode(pointer, length));
  }

  deriveGraphics(): void {
    this.call(() => this.wasm.rs_graphics_derive());
  }

  /** Decode some animations of the bundle `animation.bin`, from number `first` on.
   * Gives how many it has. Views, also open ones, then have all frames in `paint`. */
  decodeAnimations(bundle: Bytes, first: number, count: number): number {
    this.withBytes(bundle, (pointer, length) => this.wasm.rs_animations_decode(pointer, length, first, count));
    return this.numbers()[0]!;
  }

  /** Open a city file. This closes all views. The same seed gives the same city history.
   * With a file that cannot be opened it throws, and the open city stays. */
  openCity(file: Bytes, seed: number): void {
    this.withBytes(file, (pointer, length) => this.wasm.rs_city_open(pointer, length, seed));
  }

  /** The city as a file, in its own memory. */
  saveCity(): Uint8Array<ArrayBuffer> {
    this.call(() => this.wasm.rs_city_save());
    return new Uint8Array(this.wasm.memory.buffer, this.wasm.rs_file_ptr(), this.wasm.rs_file_len()).slice();
  }

  /** The city with everything needed to go on exactly here, also during a disaster or a question. */
  saveGame(): Save {
    const city = this.saveCity();
    this.call(() => this.wasm.rs_state_save());
    const state = new Uint8Array(this.wasm.memory.buffer, this.wasm.rs_file_ptr(), this.wasm.rs_file_len()).slice();
    return { city, state };
  }

  /** Open what `saveGame` gave. False when the state does not fit the file: then the
   * city is open as `openCity` opens it. It throws, and the open city stays, for a broken file. */
  openGame({ city, state }: { city: Bytes; state: Bytes }, seed: number): boolean {
    this.withBytes(city, (pointer, length) =>
      this.lend(state, (statePointer, stateLength) => this.wasm.rs_city_resume(pointer, length, statePointer, stateLength, seed)),
    );
    return this.numbers()[0] === 1;
  }

  /** Read a city file without opening it. It throws for a file that `openCity` would refuse. */
  summary(file: Bytes): CitySummary {
    this.withBytes(file, (pointer, length) => this.wasm.rs_city_summary(pointer, length));
    const values = this.numbers();
    return { ...named(SUMMARY, values), name: String.fromCharCode(...values.slice(SUMMARY.length)) };
  }

  /** What happened since the last call, oldest first. Call it after `advance`, `answer` and
   * `query`. Of the sounds, effects and centers 256 wait, and 256 of the others; then the oldest go. */
  events(): CityEvent[] {
    this.call(() => this.wasm.rs_events());
    const values = this.numbers();
    const events: CityEvent[] = [];

    // the first number counts the dropped events
    for (let at = 1; at < values.length; ) {
      const [kind, ...names] = EVENTS[values[at] as keyof Events];
      const [day, count] = [values[at + 1]!, values[at + 2]!];
      events.push({ kind, day, ...named(names, values.slice(at + 3)) } as CityEvent);
      at += 3 + count;
    }

    return events;
  }

  /** Make the terrain of a new city. The open city stays. The same options and seed, a whole
   * number of at least 0, always make the same terrain. */
  makeTerrain({ ocean, river, hills, water, trees }: TerrainOptions, seed: number): TerrainFacts {
    this.call(() => this.wasm.rs_new_terrain(Number(ocean), Number(river), hills, water, trees, seed));
    return named(TERRAIN, this.numbers());
  }

  /** The whole terrain of `makeTerrain`. The image is valid until the next call into the engine. */
  terrainPicture(view: View = 0): ImageData {
    this.call(() => this.wasm.rs_new_picture(view));
    const [width, height] = this.numbers();
    return this.pixels(width!, height!);
  }

  /** Start a city on the terrain of `makeTerrain`, and open it. This closes all views. */
  foundCity({ difficulty, year, name, mayor }: Founding): void {
    const text = new TextEncoder();
    this.withBytes(text.encode(name), (pointer, length) =>
      this.lend(text.encode(mayor), (mayorPointer, mayorLength) =>
        this.wasm.rs_new_found(difficulty, year, pointer, length, mayorPointer, mayorLength),
      ),
    );
  }

  /** Forget the terrain of `makeTerrain`. */
  cancelTerrain(): void {
    this.wasm.rs_new_cancel();
  }

  /** Let `delta` milliseconds pass at the game speed. `now` is `performance.now()`. */
  advance(delta: number, now: number): void {
    this.call(() => this.wasm.rs_advance(delta, now));
  }

  setSpeed(speed: Speed): void {
    this.call(() => this.wasm.rs_set_speed(speed));
  }

  /** Answer the question of `status()`. The budget keeps its rates; `answerBudget` changes them. */
  answer(accept: boolean): void {
    this.call(() => this.wasm.rs_answer(Number(accept)));
  }

  /** What the question of `status()` is about. */
  question(): QuestionFacts {
    this.call(() => this.wasm.rs_question());
    return named(QUESTION, this.numbers());
  }

  /** Answer the annual budget with sixteen rates for the new year. With `automatic` the
   * next years pass without the question. The city keeps rates of ordinances and bonds. */
  answerBudget(rates: readonly number[], automatic: boolean): void {
    this.withRates(rates, (pointer, length) => this.wasm.rs_budget_answer(pointer, length, Number(automatic)));
  }

  /** The budget, or what it would be with other rates. The city stays as it is. */
  budget(rates?: readonly number[]): Budget {
    this.withRates(rates, (pointer, length) => this.wasm.rs_budget(pointer, length));
    const values = this.numbers();
    const rows = records(BUDGET_ITEM, values.slice(BUDGET.length));
    const items = Object.fromEntries(BUDGET_ITEMS.map((name, at) => [name, rows[at]])) as Budget['items'];
    return { ...named(BUDGET, values), items };
  }

  /** The months of the year for each budget item. The first `budget().months` passed, and
   * the others are as they would be with these rates. */
  budgetMonths(rates?: readonly number[]): Record<BudgetItemName, BudgetMonth[]> {
    this.withRates(rates, (pointer, length) => this.wasm.rs_budget_months(pointer, length));
    const rows = records(BUDGET_MONTH, this.numbers());
    return Object.fromEntries(BUDGET_ITEMS.map((name, at) => [name, rows.slice(at * 12, at * 12 + 12)])) as Record<BudgetItemName, BudgetMonth[]>;
  }

  /** Set the sixteen rates, in the order of `BUDGET_ITEMS`. Values outside the range go to its end. */
  setBudget(rates: readonly number[], automatic: boolean): void {
    this.withRates(rates, (pointer, length) => this.wasm.rs_budget_set(pointer, length, Number(automatic)));
  }

  ordinances(): Ordinances {
    this.call(() => this.wasm.rs_ordinances());
    const values = this.numbers();
    const rows = records(['enabled', 'yearly'], values.slice(ORDINANCES.length));
    return { ...named(ORDINANCES, values), items: rows.map(({ enabled, yearly }) => ({ enabled: enabled === 1, yearly })) };
  }

  setOrdinance(ordinance: number, enabled: boolean): void {
    this.call(() => this.wasm.rs_ordinance_set(ordinance, Number(enabled)));
  }

  bonds(): Bonds {
    this.call(() => this.wasm.rs_bonds());
    const values = this.numbers();
    return { ...named(BONDS, values), rates: values.slice(BONDS.length) };
  }

  /** Gives why the bank refuses, or `BondRefusal.none`. */
  issueBond(): number {
    this.call(() => this.wasm.rs_bond_change(1));
    return this.numbers()[0]!;
  }

  /** Repay the oldest bond. Gives why it cannot be, or `BondRefusal.none`. */
  repayBond(): number {
    this.call(() => this.wasm.rs_bond_change(0));
    return this.numbers()[0]!;
  }

  /** The graphs in the order of `GRAPHS`. They change once in a month. */
  graphs(): Graph[] {
    this.call(() => this.wasm.rs_graphs());
    const values = this.numbers();
    return GRAPHS.map((_, at) => {
      const series = values.slice(at * GRAPH_VALUES, (at + 1) * GRAPH_VALUES);
      return { year: series.slice(0, 12), decade: series.slice(12, 32), century: series.slice(32) };
    });
  }

  population(): Population {
    this.call(() => this.wasm.rs_population());
    const values = this.numbers();
    return { ...named(POPULATION, values), cohorts: records(COHORT, values.slice(POPULATION.length)) };
  }

  industries(): Industries {
    this.call(() => this.wasm.rs_industries());
    const [taxRate, ...values] = this.numbers();
    return { taxRate: taxRate!, items: records(INDUSTRY, values) };
  }

  /** Set the extra tax of one of the eleven industries, or of all, 0 to 20. */
  setIndustryTax(industry: number | 'all', rate: number): void {
    this.call(() => this.wasm.rs_industry_tax(industry === 'all' ? -1 : industry, rate));
  }

  /** The tiles of each of the eleven uses of the land, in the order of `LAND_USES` in words.ts.
   * The percent is whole, of all counted tiles, and never rounded up. */
  landUse(): LandUse[] {
    this.call(() => this.wasm.rs_land_use());
    return records(LAND_USE, this.numbers());
  }

  neighbors(): Neighbors {
    this.call(() => this.wasm.rs_neighbors());
    const [nationalPopulation, ...values] = this.numbers();
    return { nationalPopulation: nationalPopulation!, cities: records(NEIGHBOR, values) };
  }

  /** The number of the weather now, the place of its name in `WEATHER` in small-texts.ts. */
  weather(): number {
    this.call(() => this.wasm.rs_weather());
    return this.numbers()[0]!;
  }

  /** One byte for each tile, at `x * edge + y`, in its own memory. */
  dataMap(kind: DataMap): Uint8Array<ArrayBuffer> {
    this.call(() => this.wasm.rs_map(kind));
    return new Uint8Array(this.wasm.memory.buffer, this.wasm.rs_map_ptr(), this.wasm.rs_map_len()).slice();
  }

  /** The running disaster and the units that the player sent. */
  emergency(): Emergency {
    this.call(() => this.wasm.rs_emergency());
    const values = this.numbers();
    return { ...named(EMERGENCY, values), units: records(['kind', 'x', 'y'], values.slice(EMERGENCY.length)) };
  }

  /** Start a disaster. `center` is the tile in the middle of the page. False when the city has no
   * place for it. It throws while a question waits, and after the end of the game. The speed may drop. */
  startDisaster(disaster: number, center: Place): boolean {
    this.call(() => this.wasm.rs_disaster_start(disaster, center.x, center.y));
    return this.numbers()[0] === 1;
  }

  /** Whether disasters come by themselves. */
  allowDisasters(allow: boolean): void {
    this.call(() => this.wasm.rs_disasters_allow(Number(allow)));
  }

  /** Send a unit to a tile during a disaster. When all are on the map, the first one moves. */
  sendUnit(kind: Unit, x: number, y: number): Sending {
    this.call(() => this.wasm.rs_unit_send(kind, x, y));
    const [reason, unit, count, ...sounds] = this.numbers();
    return { reason: reason!, unit: unit!, count: count!, sounds };
  }

  /** Take all units off the map. */
  recallUnits(): void {
    this.call(() => this.wasm.rs_units_recall());
  }

  status(): Status {
    this.call(() => this.wasm.rs_status());
    return named(STATUS, this.numbers());
  }

  /** The tile where the city is densest. */
  cityCenter(): { x: number; y: number } {
    this.call(() => this.wasm.rs_city_center());
    const [x, y] = this.numbers();
    return { x: x!, y: y! };
  }

  /** The tools of the original game. The city sets which it has, and some costs. */
  tools(): Tool[] {
    this.call(() => this.wasm.rs_tools());
    return records(TOOL, this.numbers());
  }

  /** What an edit would do. The city stays as it is. A tool for one place reads `finish`.
   * A line turns one time, first along its longer way, and is refused when it cannot reach `finish`. */
  plan(tool: number, start: Place, finish: Place, answers: Answers = {}): Plan {
    this.call(() => this.wasm.rs_plan(tool, ...planArguments(start, finish, answers)));
    return this.readPlan();
  }

  /** Make the edit of `plan` with the same arguments. It changes the city only when the state is ready. */
  build(tool: number, start: Place, finish: Place, answers: Answers = {}): Plan {
    this.call(() => this.wasm.rs_build(tool, ...planArguments(start, finish, answers)));
    return this.readPlan();
  }

  /** The surface of each tile of the last plan, in its order: x and y of the top, right,
   * bottom and left corner, in large pixels. Call it before anything else reads numbers. */
  planCorners(): Float64Array<ArrayBuffer> {
    this.call(() => this.wasm.rs_tiles_corners());
    return new Float64Array(this.wasm.memory.buffer, this.wasm.rs_numbers_ptr(), this.wasm.rs_numbers_len()).slice();
  }

  /** The picture of a sprite of the large size: 1000 and the building number, or a ground sprite. */
  sprite(id: number): ImageData {
    this.call(() => this.wasm.rs_sprite(id));
    const [width, height] = this.numbers();
    return this.pixels(width!, height!);
  }

  /** True until the first day after an edit. */
  canUndo(): boolean {
    return this.wasm.rs_can_undo() === 1;
  }

  /** Take the last edit back. False when the city changed since. */
  undo(): boolean {
    return this.wasm.rs_undo() === 1;
  }

  /** What is on a tile. */
  query(x: number, y: number): Query {
    this.call(() => this.wasm.rs_query(x, y));
    const values = this.numbers();
    return { ...named(QUERY, values), sounds: values.slice(QUERY.length) };
  }

  /** Turn the map a quarter turn. Every tile gets other coordinates, and an undo
   * is no longer possible. Paint everything again. `turnedPlace` gives the new tile. */
  turn(counterClockwise: boolean): void {
    this.call(() => this.wasm.rs_turn(Number(counterClockwise)));
  }

  /** The signs, from the back of the map to the front. A view must be open. */
  signs(): Sign[] {
    this.call(() => this.wasm.rs_signs());
    const values = this.numbers();
    const signs: Sign[] = [];

    for (let at = 0; at < values.length; ) {
      const [label, x, y, left, top] = values.slice(at, at + 5) as [number, number, number, number, number];
      const text = letters(values, at + 5);
      signs.push({ label, x, y, left, top, text: text.text });
      at = text.end;
    }

    return signs;
  }

  signAt(x: number, y: number): SignSite {
    this.call(() => this.wasm.rs_sign(x, y));
    const values = this.numbers();
    return { reason: values[0]!, label: values[1]!, text: letters(values, 2).text };
  }

  /** Place a sign, change its text, or take it away with an empty text. Gives 0, or the number of a refusal. */
  setSign(x: number, y: number, text: string): number {
    this.withBytes(new TextEncoder().encode(text), (pointer, length) => this.wasm.rs_sign_set(x, y, pointer, length));
    return this.numbers()[0]!;
  }

  /** The name of the facility on a tile, or null. */
  facilityName(x: number, y: number): FacilityName | null {
    this.call(() => this.wasm.rs_name(x, y));
    const values = this.numbers();
    return values[0] === 0 ? null : { label: values[0]!, named: values[1] === 1, text: letters(values, 2).text };
  }

  /** Name the facility on a tile. An empty text gives it its first name again. False without a facility. */
  nameFacility(x: number, y: number, text: string): boolean {
    this.withBytes(new TextEncoder().encode(text), (pointer, length) => this.wasm.rs_name_set(x, y, pointer, length));
    return this.numbers()[0] === 1;
  }

  /** The stadium on a tile, or null. */
  stadium(x: number, y: number): Stadium | null {
    this.call(() => this.wasm.rs_stadium(x, y));
    const values = this.numbers();
    if (values.length === 0) return null;
    const teams: Stadium['teams'] = [];

    for (let at = 1; at < values.length; ) {
      const name = letters(values, at + 1);
      teams.push({ free: values[at] === 1, name: name.text });
      at = name.end;
    }

    return { waits: values[0] === 1, teams };
  }

  /** Give the stadium on a tile a team: 0 football, 1 baseball, 2 soccer, 3 cricket, 4 rugby.
   * False when it does not wait for one, or the team is not free. */
  setTeam(x: number, y: number, team: number, name: string): boolean {
    this.withBytes(new TextEncoder().encode(name), (pointer, length) => this.wasm.rs_stadium_team(x, y, team, pointer, length));
    return this.numbers()[0] === 1;
  }

  /** The pixels of the whole city in a view, open or not. */
  viewSize(view: View): { width: number; height: number } {
    return { width: this.wasm.rs_view_width(view), height: this.wasm.rs_view_height(view) };
  }

  /** Show the pipes, subways and tunnels, or the ground, in all views: those that are open
   * and those that open later. This also takes the changes of the city. Paint everything again. */
  showUnderground(underground: boolean): void {
    this.call(() => this.wasm.rs_underground(Number(underground)));
  }

  /** Prepare to paint the city as it is now. */
  openView(view: View): void {
    this.call(() => this.wasm.rs_view_open(view));
  }

  closeView(view: View): void {
    this.wasm.rs_view_close(view);
  }

  /** Take the changes of the city into an open view. Gives the [column, row] of
   * each region of `region` pixels to paint again. `phase` is a clock in tenths of a second. */
  syncView(view: View, region: number, phase = 0, vehicles = true): [number, number][] {
    this.call(() => this.wasm.rs_view_sync(view, region, phase, Number(vehicles)));
    return this.regions();
  }

  /** Show the dust, smoke and launches as they are at `now`, in milliseconds. New ones start
   * then, in every open view. Gives the regions of an open view to paint again, as `syncView`. */
  effects(view: View, region: number, now: number): [number, number][] {
    this.call(() => this.wasm.rs_view_effects(view, region, now));
    return this.regions();
  }

  private regions(): [number, number][] {
    const count = this.wasm.rs_regions_len();
    const values = new Int32Array(this.wasm.memory.buffer, this.wasm.rs_regions_ptr(), count * 2);
    return Array.from({ length: count }, (_, at) => [values[at * 2]!, values[at * 2 + 1]!]);
  }

  /** Where the animations change the picture of an open view inside a rectangle: at most
   * one area for each region of `region` pixels, and inside that region. */
  animated(view: View, region: number, { x, y, width, height }: Area): Area[] {
    this.call(() => this.wasm.rs_view_animated(view, region, x, y, width, height));
    return records(['x', 'y', 'width', 'height'], this.numbers());
  }

  /** Paint a rectangle of an open view, with frame `frame` of the animations. Frame 0 is the
   * still picture. The image is valid until the next call into the engine. */
  paint(view: View, x: number, y: number, width: number, height: number, frame = 0): ImageData {
    this.call(() => this.wasm.rs_view_paint(view, x, y, width, height, frame));
    return this.pixels(width, height);
  }

  /** The tile under a point in large pixels. A view must be open. */
  tileAt(x: number, y: number): { x: number; y: number } | null {
    const at = this.wasm.rs_tile_at(x, y);
    if (at < 0) return null;
    const { edge } = this.status();
    return { x: Math.floor(at / edge), y: at % edge };
  }

  /** The top, right, bottom and left corner of a tile's surface in large pixels. A view must be open. */
  tileCorners(x: number, y: number): [number, number][] {
    this.call(() => this.wasm.rs_tile_corners(x, y));
    const values = this.numbers();
    return [0, 2, 4, 6].map((at) => [values[at]!, values[at + 1]!]);
  }

  /** The image export that is compared with Godot. The page does not need it. */
  openExport(view: View): { width: number; height: number } {
    this.call(() => this.wasm.rs_export_open(view));
    return this.viewSize(view);
  }

  exportRows(top: number, rows: number, width: number): ImageData {
    this.call(() => this.wasm.rs_export_rows(top, rows));
    return this.pixels(width, rows);
  }

  private readPlan(values = this.numbers()): Plan {
    const plan = named(PLAN, values);
    const sounds = PLAN.length + plan.optionCount * 2;
    const rows = new Int32Array(this.wasm.memory.buffer, this.wasm.rs_tiles_ptr(), this.wasm.rs_tiles_len() * 5);
    return {
      ...plan,
      options: Array.from({ length: plan.optionCount }, (_, at) => ({
        answer: values[PLAN.length + at * 2]!,
        cost: values[PLAN.length + at * 2 + 1]!,
      })),
      sounds: values.slice(sounds),
      tiles: Array.from({ length: rows.length / 5 }, (_, at) => {
        const [x, y, mark, reason, value] = rows.subarray(at * 5, at * 5 + 5);
        return { x: x!, y: y!, mark: mark!, reason: reason!, value: value! };
      }),
    };
  }

  /** Open the terrain of `makeTerrain` in the terrain editor. All views close, and the open city
   * waits. The map functions then read the terrain: `status`, the views, `turn`, `query` and `undo`.
   * `advance`, `setSpeed`, `plan`, `build`, `startDisaster`, the saves and `makeTerrain` throw. */
  openTerrainEditor(): void {
    this.call(() => this.wasm.rs_land_open());
  }

  /** Close the terrain editor. All views close, and the city that waited is open again. With `keep`
   * the terrain has the edits, for `terrainPicture`, `foundCity` and the next `openTerrainEditor`. */
  closeTerrainEditor(keep: boolean): void {
    this.call(() => this.wasm.rs_land_close(Number(keep)));
  }

  /** The numbers of `makeTerrain` for the terrain with its edits, in the editor and after it. */
  terrainFacts(): TerrainFacts {
    this.call(() => this.wasm.rs_land_facts());
    return named(TERRAIN, this.numbers());
  }

  /** The tools of the terrain editor, in the order of the Godot version. */
  landTools(): LandToolFacts[] {
    this.call(() => this.wasm.rs_land_tools());
    return records(LAND_TOOL, this.numbers());
  }

  /** What a tool of the terrain editor would do. The terrain stays as it is. */
  planLand(tool: number, start: Place, finish: Place, options: LandOptions = {}): LandPlan {
    return this.landEdit(0, tool, start, finish, options);
  }

  /** Make the edit of `planLand`, which it repeats exactly. A plan that is not ready changes nothing. */
  buildLand(tool: number, start: Place, finish: Place, options: LandOptions = {}): LandPlan {
    return this.landEdit(1, tool, start, finish, options);
  }

  private landEdit(build: number, tool: number, start: Place, finish: Place, { brush = 0, round = true, levels = 1, density = 100 }: LandOptions): LandPlan {
    this.call(() => this.wasm.rs_land_edit(build, tool, start.x, start.y, finish.x, finish.y, brush, Number(round), levels, density));
    const [seaLevel, moved, ...values] = this.numbers();
    return { ...this.readPlan(values), seaLevel: seaLevel!, levels: moved! };
  }

  /** Hide parts of the ground: a sum of `HIDE`, or 0 to show all. It stays so in views that open
   * later, for other cities and after a turn. The next `syncView` of an open view gives the regions
   * to paint again. The underground view hides nothing. */
  hide(parts: number): void {
    this.wasm.rs_hide(parts);
  }

  /** The signs at the connections to the neighbor cities, from the back of the map to the front. A view must be open. */
  connections(): ConnectionSign[] {
    this.call(() => this.wasm.rs_connections());
    return records(CONNECTION, this.numbers());
  }

  // read the buffer after the call: growth of the memory detaches old views
  private pixels(width: number, height: number): ImageData {
    const pixels = new Uint8ClampedArray(this.wasm.memory.buffer, this.wasm.rs_pixels_ptr(), this.wasm.rs_pixels_len());
    return new ImageData(pixels, width, height);
  }

  private numbers(): number[] {
    return [...new Float64Array(this.wasm.memory.buffer, this.wasm.rs_numbers_ptr(), this.wasm.rs_numbers_len())];
  }

  /** Without rates the engine reads those of the city. */
  private withRates(rates: readonly number[] | undefined, call: (pointer: number, length: number) => number): void {
    this.withBytes(Int32Array.from(rates ?? []).buffer, call);
  }

  private withBytes(bytes: Bytes, call: (pointer: number, length: number) => number): void {
    this.call(() => this.lend(bytes, call));
  }

  /** Copy bytes into the linear memory for one call. A trap leaves them there. */
  private lend(bytes: Bytes, call: (pointer: number, length: number) => number): number {
    const length = bytes.byteLength;
    const pointer = this.wasm.rs_alloc(length);
    new Uint8Array(this.wasm.memory.buffer, pointer, length).set(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
    const failed = call(pointer, length);
    this.wasm.rs_free(pointer, length);
    return failed;
  }

  private call(run: () => number): void {
    let failed: boolean;

    try {
      failed = run() !== 0;
    } catch (trap) {
      // a panic stores its text before it traps
      throw new Error(this.errorText() || String(trap), { cause: trap });
    }

    if (failed) throw new Error(this.errorText());
  }

  private errorText(): string {
    const bytes = new Uint8Array(this.wasm.memory.buffer, this.wasm.rs_error_ptr(), this.wasm.rs_error_len());
    return new TextDecoder().decode(bytes);
  }
}

/** Where a tile is after a quarter turn of a map of `edge` tiles. */
export function turnedPlace({ x, y }: Place, edge: number, counterClockwise: boolean): Place {
  return counterClockwise ? { x: y, y: edge - 1 - x } : { x: edge - 1 - y, y: x };
}

/** A text in the numbers: the count of its characters, then their codes. */
function letters(values: number[], at: number): { text: string; end: number } {
  const end = at + 1 + values[at]!;
  return { text: String.fromCodePoint(...values.slice(at + 1, end)), end };
}

function named<Name extends string>(names: readonly Name[], values: number[]): Record<Name, number> {
  return Object.fromEntries(names.map((name, at) => [name, values[at]])) as Record<Name, number>;
}

/** The rest of the numbers as rows of the same names. */
function records<Name extends string>(names: readonly Name[], values: number[]): Record<Name, number>[] {
  return Array.from({ length: values.length / names.length }, (_, row) => named(names, values.slice(row * names.length)));
}

function planArguments(start: Place, finish: Place, { bridge = -1, connection = -1, underground = false, stairs = false }: Answers): PlanArguments {
  return [start.x, start.y, finish.x, finish.y, bridge, connection, Number(underground), Number(stairs)];
}
