// The signs over the map. They are drawn on the canvas of the map itself, right after
// the city, so they never lag behind it.
import type { Camera } from './camera';
import type { Engine, Sign } from './engine';
import { connectionText } from './neighbor-names';
import { canvasFont } from './settings';

/** Below this zoom a tile is narrower than 16 pixels, and the plates would hide the city. */
export const LOWEST_SIGN_ZOOM = 0.5;
const LETTER = 12;
const [INK, PAPER] = ['#14212E', '#FFFFFF'];
/** The plate, in CSS pixels: the room around the text, its height, and the pole below it. */
const [SIDE, HEIGHT, POLE] = [6, 20, 12];
const LINE = 1.5;

/** A plate on the map: a sign of the player, or one at a connection to a neighbor city. */
type Mark = Pick<Sign, 'x' | 'y' | 'left' | 'top' | 'text'>;

interface Plate {
  canvas: HTMLCanvasElement;
  /** From the left edge to the pole, in pixels of the screen. */
  middle: number;
}

export class Signs {
  /** The player wants to see them. */
  shown = true;
  /** The signs of the player. */
  list: Sign[] = [];
  /** The signs at the connections to the neighbor cities. */
  connections: Mark[] = [];
  private marks: Mark[] = [];
  private known = '';
  private readonly plates = new Map<string, Plate>();
  private density = 0;

  constructor(
    private readonly engine: Engine,
    private readonly camera: Camera,
  ) {}

  /** Read the signs of the city. True when they are not the same as before. */
  read(): boolean {
    const list = this.engine.signs();
    const connections = this.engine.connections().map((connection) => ({ ...connection, text: connectionText(connection) }));
    // from the back of the map to the front, as each of the two lists is
    const marks = [...list, ...connections].sort((a, b) => a.x + a.y - b.x - b.y || a.y - b.y);
    const key = marks.map(({ x, y, left, top, text }) => [x, y, left, top, text].join()).join('\n');
    if (key === this.known) return false;
    [this.list, this.connections, this.marks, this.known] = [list, connections, marks, key];
    const texts = new Set(marks.map(({ text }) => text));
    for (const text of this.plates.keys()) if (!texts.has(text)) this.plates.delete(text);
    return true;
  }

  /** The texts got another font. */
  forget(): void {
    this.plates.clear();
  }

  /** From the back of the map to the front. `context` counts pixels of the screen. */
  draw(context: CanvasRenderingContext2D): void {
    const { camera } = this;
    if (!this.shown) return;
    if (camera.zoom < LOWEST_SIGN_ZOOM - 1e-6) return;
    if (this.density !== camera.density) this.forget();
    this.density = camera.density;
    const { width, height } = context.canvas;

    for (const { left, top, text } of this.marks) {
      const [x, y] = camera.toScreen(left, top).map((value) => Math.round(value * camera.density)) as [number, number];
      const { canvas, middle } = this.plate(text);
      if (x + middle < 0 || x - middle > width || y < 0 || y - canvas.height > height) continue;
      context.drawImage(canvas, x - middle, y - canvas.height);
    }
  }

  private plate(text: string): Plate {
    const known = this.plates.get(text);
    if (known) return known;
    const { density } = this;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    const font = canvasFont(LETTER, density);
    context.font = font;
    const width = Math.ceil(context.measureText(text).width) + SIDE * 2;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round((HEIGHT + POLE) * density);
    context.setTransform(density, 0, 0, density, 0, 0);
    const half = LINE / 2;

    context.fillStyle = context.strokeStyle = INK;
    context.fillRect(width / 2 - 1.5, HEIGHT - 1, 3, POLE + 1);
    context.beginPath();
    context.roundRect(half, half, width - LINE, HEIGHT - LINE, 4);
    context.fillStyle = PAPER;
    context.fill();
    context.lineWidth = LINE;
    context.stroke();
    // the size of the canvas took the font away
    context.font = font;
    context.fillStyle = INK;
    context.textBaseline = 'middle';
    context.fillText(text, SIDE, HEIGHT / 2 + 0.5);
    const plate = { canvas, middle: Math.round(canvas.width / 2) };
    this.plates.set(text, plate);
    return plate;
  }
}
