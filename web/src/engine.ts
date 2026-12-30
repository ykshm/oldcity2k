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
  rs_city_open(pointer: number, length: number): number;
  rs_painter_open(view: number): number;
  rs_painter_width(): number;
  rs_painter_height(): number;
  rs_painter_rows(top: number, rows: number): number;
  rs_pixels_ptr(): number;
  rs_pixels_len(): number;
}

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

  openCity(file: ArrayBuffer): void {
    this.withBytes(file, (pointer, length) => this.wasm.rs_city_open(pointer, length));
  }

  /** Prepare the picture of the whole city: size 0 is small, 1 medium, 2 large. */
  openPainter(view: 0 | 1 | 2): { width: number; height: number } {
    this.call(() => this.wasm.rs_painter_open(view));
    return { width: this.wasm.rs_painter_width(), height: this.wasm.rs_painter_height() };
  }

  /** Full rows of the picture. The image is valid until the next call into the engine. */
  paintRows(top: number, rows: number, width: number): ImageData {
    this.call(() => this.wasm.rs_painter_rows(top, rows));
    // read the buffer after the call: growth of the memory detaches old views
    const pixels = new Uint8ClampedArray(this.wasm.memory.buffer, this.wasm.rs_pixels_ptr(), this.wasm.rs_pixels_len());
    return new ImageData(pixels, width, rows);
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
