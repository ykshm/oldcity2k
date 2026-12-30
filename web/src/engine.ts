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
  rs_city_save(): number;
  rs_file_ptr(): number;
  rs_file_len(): number;
  rs_advance(delta: number, now: number): number;
  rs_set_speed(speed: number): number;
  rs_answer(accept: number): number;
  rs_status(): number;
  rs_city_center(): number;
  rs_numbers_ptr(): number;
  rs_numbers_len(): number;
  rs_view_width(view: number): number;
  rs_view_height(view: number): number;
  rs_view_open(view: number): number;
  rs_view_close(view: number): void;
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
] as const;
export type Status = Record<(typeof STATUS)[number], number>;

export class Engine {
  private constructor(private readonly wasm: Exports) {}

  static async load(url: string): Promise<Engine> {
    const { instance } = await WebAssembly.instantiateStreaming(fetch(url));
    const engine = new Engine(instance.exports as Exports);
    engine.wasm.rs_init();
    return engine;
  }

  /** The linear memory, which only grows. */
  get memoryBytes(): number {
    return this.wasm.memory.buffer.byteLength;
  }

  decodeGraphics(bundle: ArrayBuffer): void {
    this.withBytes(bundle, (pointer, length) => this.wasm.rs_graphics_decode(pointer, length));
  }

  deriveGraphics(): void {
    this.call(() => this.wasm.rs_graphics_derive());
  }

  /** Open a city file. This closes all views. The same seed gives the same city history. */
  openCity(file: ArrayBuffer, seed: number): void {
    this.withBytes(file, (pointer, length) => this.wasm.rs_city_open(pointer, length, seed));
  }

  /** The city as a file, in its own memory. */
  saveCity(): Uint8Array<ArrayBuffer> {
    this.call(() => this.wasm.rs_city_save());
    return new Uint8Array(this.wasm.memory.buffer, this.wasm.rs_file_ptr(), this.wasm.rs_file_len()).slice();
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
    const values = this.numbers();
    return Object.fromEntries(STATUS.map((name, at) => [name, values[at]])) as Status;
  }

  /** The tile where the city is densest. */
  cityCenter(): { x: number; y: number } {
    this.call(() => this.wasm.rs_city_center());
    const [x, y] = this.numbers();
    return { x: x!, y: y! };
  }

  /** The pixels of the whole city in a view, open or not. */
  viewSize(view: View): { width: number; height: number } {
    return { width: this.wasm.rs_view_width(view), height: this.wasm.rs_view_height(view) };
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

  // read the buffer after the call: growth of the memory detaches old views
  private pixels(width: number, height: number): ImageData {
    const pixels = new Uint8ClampedArray(this.wasm.memory.buffer, this.wasm.rs_pixels_ptr(), this.wasm.rs_pixels_len());
    return new ImageData(pixels, width, height);
  }

  private numbers(): number[] {
    return [...new Float64Array(this.wasm.memory.buffer, this.wasm.rs_numbers_ptr(), this.wasm.rs_numbers_len())];
  }

  private withBytes(bytes: ArrayBuffer, call: (pointer: number, length: number) => number): void {
    const length = bytes.byteLength;
    const pointer = this.wasm.rs_alloc(length);
    new Uint8Array(this.wasm.memory.buffer, pointer, length).set(new Uint8Array(bytes));
    this.call(() => call(pointer, length));
    this.wasm.rs_free(pointer, length);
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
