// The painted city. The engine paints cells of 64 x 64 pixels; the page keeps
// them in canvases of 4 x 4 cells and copies those to the screen. Each frame
// paints only as many cells as its time allows.
import { DIVISOR, type Camera } from './camera';
import type { Area, Engine, View } from './engine';
import type { Meter } from './meter';

const CELL = 64;
const CELLS = 4;
const SHEET = CELL * CELLS;
export const SHEET_PIXELS = SHEET * SHEET;
/** The most canvases that stay, unless more are on the screen at once: 32 MiB. */
export const MAX_SHEETS = 128;
/** The canvases of the small size stay: they show through where nothing better is painted yet. */
const BASE: View = 0;
const BACKGROUND = '#18242c';
const UNDERGROUND_BACKGROUND = '#fff';

// the state of a cell; a higher number is the sync that made it old
const EMPTY = 0;
const FRESH = -1;
/** The urgency between the groups of `CityMap.tasks`. */
const GROUP = 1e9;

interface Sheet {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  cells: Int32Array;
  /** The frame of the animations in each cell. */
  frames: Uint8Array;
  view: View;
  column: number;
  row: number;
}

interface Layer {
  columns: number;
  rows: number;
  sheets: Map<number, Sheet>;
}

/** Columns and rows, the ends not included. */
interface Span {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Task {
  column: number;
  row: number;
  urgency: number;
}

/** The rectangles that change between two frames of the animations: at most one for each canvas. */
const REGION = SHEET;

export class CityMap {
  /** Drawn over the city, in pixels of the screen. */
  over: (context: CanvasRenderingContext2D) => void = () => undefined;

  view: View = 2;
  underground = false;
  /** How far an earthquake moves the picture now, in pixels of the screen. */
  private shaken: [number, number] = [0, 0];
  private readonly context: CanvasRenderingContext2D;
  private readonly layers: Layer[] = [0, 1, 2].map(() => ({ columns: 0, rows: 0, sheets: new Map() }));
  private readonly spare: Sheet[] = [];
  private syncs = 0;
  private drawn = -1;
  private changed = true;
  /** Something may be left to paint. */
  private open = true;
  private seen = -1;
  /** The usual time to paint a cell. */
  private usual = 0;
  /** The frame that new cells get, and what of the screen still shows another one. */
  private shown = 0;
  private queue: Area[] = [];
  private framed = '';
  private usualArea = 0;
  /** The cells that `queue` is about. */
  private followed: Span = { left: 0, top: 0, right: 0, bottom: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly engine: Engine,
    private readonly camera: Camera,
    private readonly meter: Meter,
  ) {
    this.context = canvas.getContext('2d', { alpha: false })!;
  }

  get sheetCount(): number {
    return this.layers.reduce((sum, layer) => sum + layer.sheets.size, this.spare.length);
  }

  resize(): void {
    const { width, height, density } = this.camera;
    this.canvas.width = Math.round(width * density);
    this.canvas.height = Math.round(height * density);
    this.changed = true;
  }

  /** Draw again although nothing changed: the browser may have dropped the picture. */
  refresh(): void {
    this.changed = true;
  }

  /** Move the picture, but not the places of the tiles for a touch. */
  shake(x: number, y: number): void {
    if (x === this.shaken[0] && y === this.shaken[1]) return;
    this.shaken = [x, y];
    // other cells can be at the edge of the screen
    this.changed = this.open = true;
  }

  /** Change between the ground and what lies under it. Every kept picture is old. */
  showUnderground(underground: boolean): void {
    this.underground = underground;
    this.engine.showUnderground(underground);
    this.forget();
  }

  /** Another city is open in the engine. */
  enter(): void {
    this.layers.forEach((layer, view) => {
      const { width, height } = this.engine.viewSize(view as View);
      Object.assign(layer, { columns: Math.ceil(width / SHEET), rows: Math.ceil(height / SHEET) });
    });
    this.forget();
  }

  /** Every kept picture is old. */
  forget(): void {
    [this.queue, this.framed] = [[], ''];
    for (const { sheets } of this.layers) {
      this.spare.push(...sheets.values());
      sheets.clear();
    }
    this.open = this.changed = true;
  }

  /** Follow the zoom. A size that was away takes the changes of the city now. */
  chooseView(phase: number): void {
    const view = this.camera.view(this.view);
    if (view === this.view) return;
    this.view = view;
    this.queue = [];
    this.sync(phase);
    this.changed = true;
  }

  /** Take the changes of the city and note which cells are old. */
  sync(phase: number): void {
    const start = performance.now();
    this.note(this.engine.syncView(this.view, CELL, phase));
    this.meter.sync.add(performance.now() - start);
  }

  /** Bring the dust, smoke and launches to `now` and note which cells are old. */
  effects(now: number): void {
    const cells = this.engine.effects(this.view, CELL, now);
    if (cells.length > 0) this.note(cells);
  }

  private note(cells: [number, number][]): void {
    this.syncs++;
    const { columns, sheets } = this.layers[this.view]!;

    for (const [column, row] of cells) {
      const sheet = sheets.get(Math.floor(row / CELLS) * columns + Math.floor(column / CELLS));
      const at = (row % CELLS) * CELLS + (column % CELLS);
      if (sheet && sheet.cells[at] === FRESH) sheet.cells[at] = this.syncs;
    }

    this.open = true;
  }

  /** Paint until `deadline`: what is missing on the screen, what is old there,
   * then the surroundings. `hurry` leaves everything but the first for later. */
  paint(deadline: number, minimum: number, hurry = false): void {
    if (this.seen !== this.camera.revision) this.open = true;
    this.seen = this.camera.revision;
    if (!this.open) return;

    let painted = 0;
    let now = performance.now();
    const shown = this.cellsOnScreen(this.view, 0);

    for (const view of this.view === BASE ? [this.view] : [this.view, BASE]) {
      for (const task of view === this.view ? this.tasks(shown) : hurry ? [] : this.baseTasks()) {
        if (hurry && task.urgency >= GROUP / 2) return;
        if (painted >= minimum && now + this.usual >= deadline) return;
        // no canvas is free for the surroundings
        if (!this.paintCell(view, task.column, task.row)) break;
        const end = performance.now();
        this.meter.paint.add(end - now);
        this.usual += (end - now - this.usual) / 16;
        now = end;
        painted++;
      }
    }

    this.open = hurry;
  }

  /** Bring the screen to a frame of the animations: for `time` milliseconds now, the
   * rest in the next calls. A frame that has begun comes to its end first. */
  animate(frame: number, time: number): void {
    if (this.queue.length === 0) this.follow(frame);
    if (this.queue.length === 0) return;
    let now = performance.now();
    const deadline = now + time;

    do {
      this.paintArea(this.queue.shift()!);
      const end = performance.now();
      this.meter.animation.add(end - now);
      this.usualArea += (end - now - this.usualArea) / 8;
      now = end;
    } while (this.queue.length > 0 && now + this.usualArea < deadline);

    // the whole screen changes at once: no edge shows between two frames
    if (this.queue.length === 0) this.changed = true;
  }

  /** Note what of the screen shows another frame. */
  private follow(frame: number): void {
    const key = `${this.view} ${this.camera.revision} ${frame}`;
    if (key === this.framed) return;
    [this.framed, this.shown] = [key, frame];
    const { left, top, right, bottom } = (this.followed = this.cellsOnScreen(this.view, 0));
    let old = false;
    for (let row = top; row < bottom && !old; row++) {
      for (let column = left; column < right && !old; column++) old = this.oldFrame(column, row);
    }
    if (!old) return;

    const areas = this.engine.animated(this.view, REGION, { x: left * CELL, y: top * CELL, width: (right - left) * CELL, height: (bottom - top) * CELL });
    const moving = new Set(areas.map(({ x, y }) => `${Math.floor(x / SHEET)} ${Math.floor(y / SHEET)}`));
    const wanted = new Set<string>();
    for (let row = top; row < bottom; row++) {
      for (let column = left; column < right; column++) {
        if (!this.oldFrame(column, row)) continue;
        const [sheetColumn, sheetRow] = [Math.floor(column / CELLS), Math.floor(row / CELLS)];
        const name = `${sheetColumn} ${sheetRow}`;
        if (moving.has(name)) wanted.add(name);
        // each frame shows the same there
        else this.sheetAt(column, row)!.frames[this.at(column, row)] = frame;
      }
    }
    this.queue = areas.filter(({ x, y }) => wanted.has(`${Math.floor(x / SHEET)} ${Math.floor(y / SHEET)}`));
  }

  private sheetAt(column: number, row: number): Sheet | undefined {
    const { columns, sheets } = this.layers[this.view]!;
    return sheets.get(Math.floor(row / CELLS) * columns + Math.floor(column / CELLS));
  }

  private at(column: number, row: number): number {
    return (row % CELLS) * CELLS + (column % CELLS);
  }

  /** A painted cell with another frame than `shown`. */
  private oldFrame(column: number, row: number): boolean {
    const sheet = this.sheetAt(column, row);
    const at = this.at(column, row);
    return sheet !== undefined && sheet.cells[at] !== EMPTY && sheet.frames[at] !== this.shown;
  }

  private paintArea({ x, y, width, height }: Area): void {
    const [column, row] = [Math.floor(x / SHEET), Math.floor(y / SHEET)];
    const sheet = this.sheetAt(column * CELLS, row * CELLS);
    if (!sheet) return;
    sheet.context.putImageData(this.engine.paint(this.view, x, y, width, height, this.shown), x - column * SHEET, y - row * SHEET);
    // the cells beside the rectangle look the same in each frame, but only those that `follow` looked at are known
    const { left, top, right, bottom } = this.followed;
    for (let at = 0; at < CELLS * CELLS; at++) {
      const [cellColumn, cellRow] = [column * CELLS + (at % CELLS), row * CELLS + Math.floor(at / CELLS)];
      if (cellColumn >= left && cellColumn < right && cellRow >= top && cellRow < bottom) sheet.frames[at] = this.shown;
    }
  }

  /** Everything on the screen has been painted at least once. */
  get complete(): boolean {
    const span = this.cellsOnScreen(this.view, 0);
    for (let row = span.top; row < span.bottom; row++) {
      for (let column = span.left; column < span.right; column++) if (this.cell(this.view, column, row) === EMPTY) return false;
    }
    return true;
  }

  draw(): void {
    if (!this.changed && this.drawn === this.camera.revision) return;
    this.changed = false;
    this.drawn = this.camera.revision;
    this.context.fillStyle = this.underground ? UNDERGROUND_BACKGROUND : BACKGROUND;
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.imageSmoothingEnabled = false;

    if (!this.complete) {
      for (const view of ([0, 1, 2] as View[]).filter((view) => view !== this.view)) this.drawLayer(view);
    }
    this.drawLayer(this.view);
    if (this.underground) return;
    this.context.setTransform(1, 0, 0, 1, ...this.shaken);
    this.over(this.context);
    this.context.setTransform(1, 0, 0, 1, 0, 0);
  }

  private drawLayer(view: View): void {
    const { columns, sheets } = this.layers[view]!;
    const { scale, left, top } = this.placement(view);
    const span = this.span(view, SHEET, 0);
    // whole screen pixels for every edge, so that no gap shows between canvases
    const edge = (at: number, offset: number): number => Math.round(at * SHEET * scale) - offset;

    for (let row = span.top; row < span.bottom; row++) {
      for (let column = span.left; column < span.right; column++) {
        const sheet = sheets.get(row * columns + column);
        if (!sheet) continue;
        const [x, y] = [edge(column, left), edge(row, top)];
        this.context.drawImage(sheet.canvas, x, y, edge(column + 1, left) - x, edge(row + 1, top) - y);
      }
    }
  }

  /** The screen pixels per pixel of a size, and the picture point at the left top, in whole screen pixels. */
  private placement(view: View): { scale: number; left: number; top: number } {
    const { x, y, zoom, density, middleX, middleY } = this.camera;
    const exact = zoom * density * DIVISOR[view];
    const scale = Math.abs(exact - Math.round(exact)) < 1e-6 ? Math.round(exact) : exact;
    return { scale, left: Math.round((x * zoom - middleX) * density) - this.shaken[0], top: Math.round((y * zoom - middleY) * density) - this.shaken[1] };
  }

  /** The squares of `edge` pixels on the screen, and `margin` more on each side. */
  private span(view: View, edge: number, margin: number): Span {
    const { scale, left, top } = this.placement(view);
    const { columns, rows } = this.layers[view]!;
    const size = edge * scale;
    const [right, bottom] = [(columns * SHEET) / edge, (rows * SHEET) / edge];
    const limit = (value: number, end: number): number => Math.min(end, Math.max(0, value));

    return {
      left: limit(Math.floor(left / size) - margin, right),
      top: limit(Math.floor(top / size) - margin, bottom),
      right: limit(Math.ceil((left + this.canvas.width) / size) + margin, right),
      bottom: limit(Math.ceil((top + this.canvas.height) / size) + margin, bottom),
    };
  }

  private cellsOnScreen(view: View, margin: number): Span {
    return this.span(view, CELL, margin);
  }

  private cell(view: View, column: number, row: number): number {
    const { columns, sheets } = this.layers[view]!;
    const sheet = sheets.get(Math.floor(row / CELLS) * columns + Math.floor(column / CELLS));
    return sheet ? sheet.cells[(row % CELLS) * CELLS + (column % CELLS)]! : EMPTY;
  }

  private tasks(shown: Span): Task[] {
    const around = this.cellsOnScreen(this.view, CELLS / 2);
    const [middleX, middleY] = [(shown.left + shown.right - 1) / 2, (shown.top + shown.bottom - 1) / 2];
    const tasks: Task[] = [];

    for (let row = around.top; row < around.bottom; row++) {
      for (let column = around.left; column < around.right; column++) {
        const cell = this.cell(this.view, column, row);
        if (cell === FRESH) continue;
        const visible = column >= shown.left && column < shown.right && row >= shown.top && row < shown.bottom;
        const distance = Math.hypot(column - middleX, row - middleY);
        // groups far apart: missing here, old here (the oldest first), missing around, old around
        const group = (visible ? 0 : 2) + (cell === EMPTY ? 0 : 1);
        const age = cell === EMPTY ? 0 : this.syncs - cell;
        tasks.push({ column, row, urgency: group * GROUP - Math.min(age, 1e5) * 1e3 + distance });
      }
    }

    return tasks.sort((a, b) => a.urgency - b.urgency);
  }

  /** The cells of the small size that were never painted. */
  private baseTasks(): Task[] {
    const { columns, rows } = this.layers[BASE]!;
    const tasks: Task[] = [];

    for (let row = 0; row < rows * CELLS; row++) {
      for (let column = 0; column < columns * CELLS; column++) {
        if (this.cell(BASE, column, row) === EMPTY) tasks.push({ column, row, urgency: 0 });
      }
    }

    return tasks;
  }

  private paintCell(view: View, column: number, row: number): boolean {
    const sheet = this.sheet(view, Math.floor(column / CELLS), Math.floor(row / CELLS));
    if (!sheet) return false;
    const image = this.engine.paint(view, column * CELL, row * CELL, CELL, CELL, this.shown);
    sheet.context.putImageData(image, (column % CELLS) * CELL, (row % CELLS) * CELL);
    sheet.cells[(row % CELLS) * CELLS + (column % CELLS)] = FRESH;
    sheet.frames[(row % CELLS) * CELLS + (column % CELLS)] = this.shown;
    this.changed = true;
    return true;
  }

  /** The canvas for a place. It takes a new one, a spare one, or the one that is farthest away. */
  private sheet(view: View, column: number, row: number): Sheet | null {
    const { columns, sheets } = this.layers[view]!;
    const key = row * columns + column;
    const known = sheets.get(key);
    if (known) return known;

    if (this.spare.length === 0 && this.sheetCount >= MAX_SHEETS) this.release();
    let sheet = this.spare.pop();

    if (!sheet) {
      const span = this.span(this.view, SHEET, 0);
      const needed =
        view === BASE ||
        (view === this.view && column >= span.left && column < span.right && row >= span.top && row < span.bottom);
      if (this.sheetCount >= MAX_SHEETS && !needed) return null;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SHEET;
      sheet = { canvas, context: canvas.getContext('2d')!, cells: new Int32Array(CELLS * CELLS), frames: new Uint8Array(CELLS * CELLS), view, column, row };
    }

    sheet.context.clearRect(0, 0, SHEET, SHEET);
    sheet.cells.fill(EMPTY);
    Object.assign(sheet, { view, column, row });
    sheets.set(key, sheet);
    return sheet;
  }

  /** Move the canvas that is farthest from the screen to the spare ones. */
  private release(): void {
    const span = this.span(this.view, SHEET, 1);
    let [farthest, distance]: [Sheet | null, number] = [null, 0];

    for (const { sheets } of this.layers) {
      for (const sheet of sheets.values()) {
        if (sheet.view === BASE) continue;
        const current = sheet.view === this.view;
        if (current && sheet.column >= span.left && sheet.column < span.right && sheet.row >= span.top && sheet.row < span.bottom) continue;
        const size = SHEET * DIVISOR[sheet.view];
        const away = Math.hypot((sheet.column + 0.5) * size - this.camera.x, (sheet.row + 0.5) * size - this.camera.y);
        // another size goes before this one
        const score = away + 1 + (current ? 0 : 1e6);
        if (score > distance) [farthest, distance] = [sheet, score];
      }
    }

    if (!farthest) return;
    const layer = this.layers[farthest.view]!;
    layer.sheets.delete(farthest.row * layer.columns + farthest.column);
    this.spare.push(farthest);
  }
}
