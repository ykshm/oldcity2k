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
  rs_numbers_ptr(): number;
  rs_numbers_len(): number;
  rs_view_width(view: number): number;
  rs_view_height(view: number): number;
  rs_view_open(view: number): number;
  rs_view_close(view: number): void;
  rs_underground(underground: number): number;
  rs_view_sync(view: number, region: number, phase: number, vehicles: number): number;
  rs_regions_ptr(): number;
  rs_regions_len(): number;
  rs_view_paint(view: number, x: number, y: number, width: number, height: number): number;
  rs_pixels_ptr(): number;
  rs_pixels_len(): number;
  rs_tile_at(x: number, y: number): number;
  rs_tile_corners(x: number, y: number): number;
  rs_export_open(view: number): number;
  rs_export_rows(top: number, rows: number): number;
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
  1: ['notice', 'id'],
  2: ['news', 'story', 'argument'],
  3: ['sound', 'id', 'plays', 'thing', 'x', 'y'],
  4: ['effect', 'earthquake', 'x', 'y', 'sprite', 'offsetX', 'offsetY', 'flip', 'frame', 'altitude', 'frames', 'frameMs', 'distance', 'depthX', 'depthY'],
  5: ['center', 'x', 'y'],
  6: ['newspaper', 'paper'],
  7: ['gameOver', 'reason', 'funds', 'sound'],
  8: ['disasterSlowed'],
  9: ['month', 'year', 'month'],
  10: ['question', 'question'],
  11: ['disasterStart', 'disaster', 'x', 'y'],
  12: ['disasterEnd', 'disaster'],
} as const;
type Events = typeof EVENTS;
type EventOf<Row> = Row extends readonly [infer Kind, ...infer Names extends string[]]
  ? { kind: Kind; day: number } & Record<Names[number], number>
  : never;
/** What happened in the city. `kind` tells which values it has. */
export type CityEvent = { [Key in keyof Events]: EventOf<Events[Key]> }[keyof Events];

export const GameOver = { bankruptcy: 1, won: 2, lost: 3 } as const;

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
const TOOL = ['tool', 'group', 'shape', 'size', 'cost', 'available', 'underground'] as const;
/** `size` is the width in tiles, and `cost` the cost of one tile or building. */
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

  /** Answer the question of `status()`. The budget keeps its rates. */
  answer(accept: boolean): void {
    this.call(() => this.wasm.rs_answer(Number(accept)));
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
    const values = this.numbers();
    return Array.from({ length: values.length / TOOL.length }, (_, row) => named(TOOL, values.slice(row * TOOL.length)));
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
    const count = this.wasm.rs_regions_len();
    const values = new Int32Array(this.wasm.memory.buffer, this.wasm.rs_regions_ptr(), count * 2);
    return Array.from({ length: count }, (_, at) => [values[at * 2]!, values[at * 2 + 1]!]);
  }

  /** Paint a rectangle of an open view. The image is valid until the next call into the engine. */
  paint(view: View, x: number, y: number, width: number, height: number): ImageData {
    this.call(() => this.wasm.rs_view_paint(view, x, y, width, height));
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

  private readPlan(): Plan {
    const values = this.numbers();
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

  // read the buffer after the call: growth of the memory detaches old views
  private pixels(width: number, height: number): ImageData {
    const pixels = new Uint8ClampedArray(this.wasm.memory.buffer, this.wasm.rs_pixels_ptr(), this.wasm.rs_pixels_len());
    return new ImageData(pixels, width, height);
  }

  private numbers(): number[] {
    return [...new Float64Array(this.wasm.memory.buffer, this.wasm.rs_numbers_ptr(), this.wasm.rs_numbers_len())];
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

function named<Name extends string>(names: readonly Name[], values: number[]): Record<Name, number> {
  return Object.fromEntries(names.map((name, at) => [name, values[at]])) as Record<Name, number>;
}

function planArguments(start: Place, finish: Place, { bridge = -1, connection = -1, underground = false, stairs = false }: Answers): PlanArguments {
  return [start.x, start.y, finish.x, finish.y, bridge, connection, Number(underground), Number(stairs)];
}
