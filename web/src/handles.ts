// The handles of docs/web-port/design ("つまみ"): round knobs away from their
// tile, with a line to it, so that the finger never covers the tile it moves.
import type { Camera } from './camera';
import { canvasFont } from './settings';

/** Every size and distance of the handles, in CSS pixels. Change them here. */
export const HANDLE = {
  /** The radius of a knob, and the radius that a finger can press. */
  radius: 24,
  reach: 28,
  /** From the edge of the target to the middle of the knob, and the least distance from its middle. */
  gap: 56,
  least: 72,
  /** The added distance of the second ring of places, used when the near ones are covered. */
  farther: 75,
  /** The clear space between a knob and the bars. */
  clear: 5,
  /** The map moves when the target comes this near to the edge of the free map, or the finger this near to the screen edge. */
  edge: 38,
  screenEdge: 20,
  /** The finger must go this far toward the edge first. */
  toward: 12,
  /** The highest speed of the map then, in pixels per millisecond. */
  scroll: 0.16,
  /** A target keeps its tile until the finger is this part of a tile past its border. */
  sticky: 0.25,
  /** A building moves when its middle is this part of a tile away. */
  stickyBuilding: 0.65,
} as const;

/** Half a tile of the large graphics. */
const HALF_WIDTH = 16;
const HALF_HEIGHT = 8;
const D45 = Math.SQRT1_2;
const [COS15, SIN15] = [0.966, 0.259];
// x, y and the cost of each direction: below first, then beside, then above
const DIRECTIONS: [number, number, number][] = [
  [0, 1, 0],
  [-D45, D45, 1],
  [D45, D45, 1],
  [-1, 0, 2.2],
  [1, 0, 2.2],
  [-D45, -D45, 3.2],
  [D45, -D45, 3.2],
  [0, -1, 4],
  // leaning ones, for two knobs near a corner of the screen
  [-SIN15, COS15, 1.4],
  [SIN15, COS15, 1.4],
  [-COS15, SIN15, 2.6],
  [COS15, SIN15, 2.6],
  [-COS15, -SIN15, 2.8],
  [COS15, -SIN15, 2.8],
  [-SIN15, -COS15, 4.2],
  [SIN15, -COS15, 4.2],
];
const SPOTS = [...DIRECTIONS.map(([x, y, cost]) => ({ x, y, cost, far: 0 })), ...DIRECTIONS.map(([x, y, cost]) => ({ x, y, cost: cost + 5, far: HANDLE.farther }))];
/** Look at this many tiles of a plan at most. */
const MOST_TILES = 300;
const SIGN = '#0B55A5';
/** The size of the letter in a knob. */
const LETTER = 16;

export type Part = 'a' | 'b';
type Point = [number, number];

export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What the handles need to know about the plan. */
export interface Targets {
  /** One for a building, two for a line or an area. */
  parts: readonly Part[];
  /** The width of a target in tiles. */
  size: number;
  /** The start and the finish are the same. */
  single: boolean;
  /** The top, right, bottom and left corner of a target, in the city. */
  corners(part: Part): Point[];
  /** Tiles that a knob should not cover: the x and y of their middle, in the city. */
  middles: Float64Array;
  /** Changes with the plan. */
  version: number;
}

interface Knob {
  part: Part;
  spot: number;
  x: number;
  y: number;
  bad: boolean;
  cost: number;
}

export class Handles {
  /** The part of the screen that no bar covers, and the parts on the map that a knob keeps clear of. */
  free: Area = { left: 0, top: 0, right: 1, bottom: 1 };
  blocks: Area[] = [];
  /** There are no handles on the screen for a mouse. */
  off = false;
  /** Changes when a handle moves without the camera. */
  revision = 0;
  private last: Partial<Record<Part, number>> = {};
  private held: { part: Part; fromTarget: Point; toKnob: Point; x: number; y: number } | null = null;
  private known: { key: string; knobs: Knob[] } = { key: '', knobs: [] };

  constructor(
    private readonly camera: Camera,
    private readonly targets: () => Targets | null,
  ) {}

  /** The bars changed. */
  place(free: Area, blocks: Area[]): void {
    Object.assign(this, { free, blocks });
    this.known.key = '';
    this.revision++;
  }

  get holding(): boolean {
    return this.held !== null;
  }

  /** The middle of a target on the screen. */
  middle(targets: Targets, part: Part): Point {
    const corners = targets.corners(part);
    const sum = corners.reduce<Point>(([x, y], corner) => [x + corner[0], y + corner[1]], [0, 0]);
    return this.camera.toScreen(sum[0] / corners.length, sum[1] / corners.length);
  }

  /** The knob under a finger. */
  hit(x: number, y: number): Knob | null {
    let [best, distance]: [Knob | null, number] = [null, HANDLE.reach];
    for (const knob of this.layout()) {
      const away = Math.hypot(knob.x - x, knob.y - y);
      if (away <= distance) [best, distance] = [knob, away];
    }
    return best;
  }

  grab(knob: Knob, x: number, y: number): void {
    const middle = this.middle(this.targets()!, knob.part);
    this.held = { part: knob.part, fromTarget: [x - middle[0], y - middle[1]], toKnob: [knob.x - x, knob.y - y], x, y };
    this.revision++;
  }

  /** Where the finger wants the middle of the target. */
  follow(x: number, y: number): Point {
    const held = this.held!;
    Object.assign(held, { x, y });
    this.revision++;
    return [x - held.fromTarget[0], y - held.fromTarget[1]];
  }

  drop(): void {
    this.held = null;
    this.revision++;
  }

  /** The knobs on the screen. A target outside the free map has none. */
  layout(): Knob[] {
    const targets = this.off ? null : this.targets();
    if (!targets) {
      this.last = {};
      return [];
    }
    const key = `${this.camera.revision} ${targets.version}`;
    if (this.known.key === key) return this.known.knobs;

    let best: Knob[] = [];
    let low = Infinity;
    const sets = targets.parts.map((part) => this.options(targets, part));
    const [first, second] = sets as [Knob[], Knob[] | undefined];

    if (!second) best = [first.reduce((a, b) => (b.cost < a.cost ? b : a))];
    else {
      const [middleA, middleB] = [this.middle(targets, 'a'), this.middle(targets, 'b')];
      const near = (knob: Knob, [x, y]: Point): boolean => Math.hypot(knob.x - x, knob.y - y) < HANDLE.radius + 14;
      for (const a of first) {
        for (const b of second) {
          let cost = a.cost + b.cost;
          if (!a.bad && !b.bad && Math.hypot(a.x - b.x, a.y - b.y) < HANDLE.reach * 2) cost += 60;
          if (near(a, middleB)) cost += 20;
          if (near(b, middleA)) cost += 20;
          if (cost < low) [low, best] = [cost, [a, b]];
        }
      }
    }

    const knobs = best.filter((knob) => !knob.bad);
    for (const knob of knobs) this.last[knob.part] = knob.spot;
    this.known = { key, knobs };
    return knobs;
  }

  /** Each place for the knob of a target, and how bad it is. */
  private options(targets: Targets, part: Part): Knob[] {
    const [middleX, middleY] = this.middle(targets, part);
    const margin = HANDLE.radius + HANDLE.clear;
    const { middles } = targets;
    const step = Math.max(1, Math.ceil(middles.length / 2 / MOST_TILES)) * 2;

    return SPOTS.map((direction, spot) => {
      const away = Math.max(HANDLE.least, this.edgeOf(targets, direction.x, direction.y) + HANDLE.gap) + direction.far;
      const [x, y] = [middleX + direction.x * away, middleY + direction.y * away];
      const { left, top, right, bottom } = this.free;
      const bad =
        x < left + margin ||
        x > right - margin ||
        y < top + margin ||
        y > bottom - margin ||
        this.blocks.some((block) => x > block.left - margin && x < block.right + margin && y > block.top - margin && y < block.bottom + margin);
      // the direction stays while the map moves
      let cost = direction.cost - (this.last[part] === spot ? 1.5 : 0) + (bad ? 1000 : 0);

      if (!bad) {
        const [cityX, cityY] = this.camera.toCity(x, y);
        const clear = (HANDLE.radius + 8) / this.camera.zoom;
        let covered = 0;
        for (let at = 0; at < middles.length && covered < 5; at += step) {
          if (Math.hypot(middles[at]! - cityX, middles[at + 1]! - cityY) < clear) covered++;
        }
        cost += Math.min(3, covered * 0.7);
      }
      return { part, spot, x, y, bad, cost };
    });
  }

  /** From the middle of a target to its edge, in a direction. */
  private edgeOf({ size }: Targets, x: number, y: number): number {
    const scale = this.camera.zoom * size;
    return 1 / (Math.abs(x) / (HALF_WIDTH * scale) + Math.abs(y) / (HALF_HEIGHT * scale));
  }

  draw(context: CanvasRenderingContext2D): void {
    const targets = this.targets();
    if (!targets || this.off) return;
    const { held } = this;
    const two = targets.parts.length > 1;
    if (two && !targets.single) this.outline(context, targets, held?.part === 'b' ? 'a' : 'b', false);
    this.outline(context, targets, held?.part ?? 'a', held !== null);
    // while a finger holds one, the other goes
    if (held) this.knob(context, targets, held.part, held.x + held.toKnob[0], held.y + held.toKnob[1], true);
    else for (const { part, x, y } of this.layout()) this.knob(context, targets, part, x, y, false);
  }

  private outline(context: CanvasRenderingContext2D, targets: Targets, part: Part, held: boolean): void {
    const end = part === 'b';
    context.beginPath();
    for (const [x, y] of targets.corners(part)) context.lineTo(...this.camera.toScreen(x, y));
    context.closePath();
    if (targets.parts.length > 1) {
      context.fillStyle = 'rgba(255,255,255,.5)';
      context.fill();
    }
    context.lineJoin = 'round';
    context.lineWidth = held ? 9 : 6;
    context.strokeStyle = end ? '#fff' : SIGN;
    context.stroke();
    context.lineWidth = held ? 4.5 : 2.5;
    context.strokeStyle = end ? SIGN : '#fff';
    context.stroke();
  }

  private knob(context: CanvasRenderingContext2D, targets: Targets, part: Part, x: number, y: number, held: boolean): void {
    const [targetX, targetY] = this.middle(targets, part);
    const distance = Math.hypot(x - targetX, y - targetY) || 1;
    const [alongX, alongY] = [(x - targetX) / distance, (y - targetY) / distance];
    const start = Math.min(this.edgeOf(targets, alongX, alongY), distance);
    const end = part === 'b';
    const circle = (radius: number): void => {
      context.beginPath();
      context.arc(x, y, radius, 0, 7);
    };

    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(targetX + alongX * start, targetY + alongY * start);
    context.lineTo(x, y);
    context.lineWidth = 7;
    context.strokeStyle = SIGN;
    context.stroke();
    context.lineWidth = 3;
    context.strokeStyle = '#fff';
    context.stroke();

    circle(HANDLE.radius + (held ? 4 : 0));
    context.fillStyle = '#fff';
    context.fill();
    circle(HANDLE.radius + (held ? 1.5 : -2.5));
    context.fillStyle = end ? SIGN : '#fff';
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = SIGN;
    context.stroke();

    // an arrow on each side: it can be pulled
    context.fillStyle = end ? '#fff' : SIGN;
    for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as Point[]) {
      context.beginPath();
      context.moveTo(x + a * 18, y + b * 18);
      context.lineTo(x + a * 13 - b * 4.5, y + b * 13 + a * 4.5);
      context.lineTo(x + a * 13 + b * 4.5, y + b * 13 - a * 4.5);
      context.fill();
    }

    if (targets.parts.length === 1) {
      context.strokeStyle = SIGN;
      context.beginPath();
      context.moveTo(x - 10, y);
      context.lineTo(x + 10, y);
      context.moveTo(x, y - 10);
      context.lineTo(x, y + 10);
      context.stroke();
      return;
    }
    context.font = canvasFont(LETTER, context.getTransform().a);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(end ? '終' : '始', x, y + 0.5);
  }
}
