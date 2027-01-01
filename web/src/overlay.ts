// What a tool shows over the map: the tiles of the plan, a pale picture of the
// building, the handles, and the tile of a query. It has its own canvas, so the
// map does not draw again when only this changes.
import type { Builder } from './builder';
import type { Camera } from './camera';
import { Known } from './catalog';
import { Mark, PlanState, Shape, type Place } from './engine';

const NO_CHANGE = 10;
/** The most pixels for each CSS pixel. A third one costs time in each frame of a pull and shows little. */
const MOST_DENSITY = 2;

type Look = 'placed' | 'refused' | 'affected' | 'idle';
const LOOKS: Record<Look, { fill: string; line: string }> = {
  placed: { fill: 'rgba(255,206,46,.62)', line: '#5B4300' },
  refused: { fill: 'rgba(214,38,30,.60)', line: '#5E0B07' },
  affected: { fill: 'rgba(255,128,0,.55)', line: '#6B3000' },
  // nothing to change there: not a mistake
  idle: { fill: 'rgba(255,255,255,.22)', line: 'rgba(20,33,46,.45)' },
};

export class Overlay {
  /** The corners of the tile that the player asked about. */
  asked: [number, number][] | null = null;
  private readonly context: CanvasRenderingContext2D;
  private readonly paths = new Map<Look, Path2D>();
  private version = -1;
  private drawn = '';
  private changes = 0;
  /** How far an earthquake moves the tiles now, in CSS pixels. The handles stay: a finger must find them. */
  private shaken: [number, number] = [0, 0];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly builder: Builder,
    private readonly picture: (sprite: number) => HTMLCanvasElement,
    private readonly corners: (x: number, y: number) => [number, number][],
  ) {
    this.context = canvas.getContext('2d')!;
  }

  resize(): void {
    const { width, height } = this.camera;
    const density = this.density;
    this.canvas.width = Math.round(width * density);
    this.canvas.height = Math.round(height * density);
    this.changes++;
  }

  private get density(): number {
    return Math.min(this.camera.density, MOST_DENSITY);
  }

  /** Draw again although nothing changed. */
  refresh(): void {
    this.changes++;
  }

  shake(x: number, y: number): void {
    if (x === this.shaken[0] && y === this.shaken[1]) return;
    this.shaken = [x, y];
    this.changes++;
  }

  ask(corners: [number, number][] | null): void {
    this.asked = corners;
    this.changes++;
  }

  draw(): void {
    const { camera, builder, context } = this;
    const key = [camera.revision, builder.version, builder.handles.revision, this.changes, this.hovered?.x, this.hovered?.y].join();
    if (key === this.drawn) return;
    this.drawn = key;
    // an empty canvas over the map costs time too
    const empty = !builder.plan && !this.asked && !this.hovered;
    this.canvas.hidden = empty;
    if (empty) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.version !== builder.version) this.trace();
    this.version = builder.version;
    const { zoom, x, y, middleX, middleY } = camera;
    const { density } = this;
    const [shakenX, shakenY] = this.shaken;

    if (builder.plan) {
      // the paths are in pixels of the city
      const scale = density * zoom;
      context.setTransform(scale, 0, 0, scale, (middleX - x * zoom + shakenX) * density, (middleY - y * zoom + shakenY) * density);
      this.fill('idle', 'placed', 'affected', 'refused');
      const { ghost } = builder;
      if (ghost) {
        const refused = builder.plan.state === PlanState.refused;
        const image = this.picture(ghost.sprite);
        context.imageSmoothingEnabled = false;
        context.globalAlpha = refused ? 0.6 : 0.85;
        context.drawImage(image, ghost.left, ghost.bottom - image.height);
        context.globalAlpha = 1;
        // the building must not hide why it cannot stand there
        this.fill('refused');
      }
    }
    context.setTransform(density, 0, 0, density, shakenX * density, shakenY * density);
    if (this.hovered) this.over(this.hovered);
    if (this.asked) this.frame(this.asked);
    context.setTransform(density, 0, 0, density, 0, 0);
    builder.handles.draw(context);
  }

  private fill(...looks: Look[]): void {
    for (const look of looks) {
      const path = this.paths.get(look);
      if (!path) continue;
      this.context.fillStyle = LOOKS[look].fill;
      this.context.fill(path);
      this.context.strokeStyle = LOOKS[look].line;
      this.context.lineWidth = 1.5 / this.camera.zoom;
      this.context.stroke(path);
    }
  }

  /** The tile under the mouse, while no plan shows what a press does. */
  private get hovered(): Place | null {
    return this.builder.plan ? null : this.builder.over;
  }

  private over({ x, y }: Place): void {
    const { context, builder } = this;
    context.beginPath();
    for (const [left, top] of this.corners(x, y)) context.lineTo(...this.camera.toScreen(left, top));
    context.closePath();
    context.lineJoin = 'round';
    context.lineWidth = 2;
    if (builder.tool) {
      context.fillStyle = 'rgba(255,206,46,.4)';
      context.fill();
    }
    context.strokeStyle = builder.tool ? '#FFCE2E' : 'rgba(255,255,255,.85)';
    context.stroke();
  }

  private frame(corners: [number, number][]): void {
    const { context } = this;
    context.beginPath();
    for (const [x, y] of corners) context.lineTo(...this.camera.toScreen(x, y));
    context.closePath();
    context.lineJoin = 'round';
    for (const [width, color] of [[6, '#0B55A5'], [2.5, '#fff']] as const) {
      context.lineWidth = width;
      context.strokeStyle = color;
      context.stroke();
    }
  }

  /** Make a path of the tiles for each look. */
  private trace(): void {
    this.paths.clear();
    const { plan, corners, tool, single } = this.builder;
    if (!plan || !tool) return;
    // the first tile of a route may be a road that is already there
    const open = tool.shape !== Shape.point && single;
    // a refused route places nothing, also before the obstacle
    const refusedRoute = tool.shape === Shape.line && plan.state === PlanState.refused && tool.tool !== Known.tunnel;

    plan.tiles.forEach(({ mark, reason }, at) => {
      let look: Look = mark === Mark.affected ? 'affected' : mark === Mark.reused ? 'idle' : mark === Mark.placed ? 'placed' : 'refused';
      if (look === 'refused' && (reason === NO_CHANGE || (open && plan.reason === NO_CHANGE))) look = 'idle';
      if (refusedRoute && look === 'refused' && reason === 11 && plan.reason !== 11) look = 'idle';
      let path = this.paths.get(look);
      if (!path) this.paths.set(look, (path = new Path2D()));
      path.moveTo(corners[at * 8]!, corners[at * 8 + 1]!);
      for (let corner = 2; corner < 8; corner += 2) path.lineTo(corners[at * 8 + corner]!, corners[at * 8 + corner + 1]!);
      path.closePath();
    });
  }
}
