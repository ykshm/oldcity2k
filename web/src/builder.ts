// Building in three steps (docs/web-port/design, way イ): the player picks tiles,
// sees the plan and its cost, and then confirms. One finger on the map still
// moves the map; only the handles move the tiles.
import type { Camera } from './camera';
import { Known, LAND_SIDE, SIGN, unitOf } from './catalog';
import { Mark, PlanQuestion, PlanState, Shape, WHOLE_MAP, type Answers, type Engine, type Place, type Plan, type Tool, type Unit } from './engine';
import { HANDLE, Handles, type Part, type Targets } from './handles';
import type { Meter } from './meter';
import { BUILT_NOTICES, PLAN_CHANGED, reasonText, REFUSED_BUILD } from './words';

/** While a finger moves, the plans take at most one part of this many of the time. */
const PLAN_SHARE = 4;

type Point = [number, number];

/** Where the plans and the edits come from: the engine, or the terrain editor. */
export type Planner = Pick<Engine, 'plan' | 'build'>;

export interface Events {
  /** The tool, the tiles or the plan changed. */
  changed(): void;
  /** The city changed. */
  built(): void;
  /** The numbers of the sounds of an edit, done or refused. */
  heard(sounds: number[], tool: Tool): void;
  say(text: string): void;
  /** An edit is done; `notice` is what it leads to, or 0. */
  noticed(notice: number, place: Place | undefined): void;
  /** The view must show the ground or what lies under it. */
  showUnderground(underground: boolean): void;
  /** A building stands; `place` is one of its tiles. */
  placed(tool: Tool, place: Place): void;
  /** Write on the sign of a tile. */
  sign(place: Place): void;
  /** Send a unit against the disaster. True when it went. */
  send(unit: Unit, place: Place): boolean;
  /** With a mouse: the plan waits for a choice of the player, and then for `accept`. */
  asks(): void;
}

export class Builder {
  tool: Tool | null = null;
  plan: Plan | null = null;
  underground = false;
  answers: Answers = {};
  /** The area reached `LAND_SIDE`. */
  limited = false;
  readonly handles: Handles;
  planner: Planner;
  /** The surface of the tiles of the plan, 8 numbers each. */
  corners = new Float64Array();
  version = 0;

  private a: Place = { x: 0, y: 0 };
  private b: Place = { x: 0, y: 0 };
  private targets: Targets | null = null;
  private held: { part: Part | 'ab'; first: boolean; start: Point; finger: Point; moved: boolean } | null = null;
  private stuck: Place | null = null;
  /** The mouse pulls a plan: where it began. */
  private stroke: Place | null = null;
  /** Where the mouse is, and the tile under it. */
  private pointer: Point | null = null;
  over: Place | null = null;
  /** The plan waits for an answer of the player: the mouse does not move it. */
  waits = false;
  /** What the mouse planned last: while it stays there, a building that just came shows no new plan. */
  private aimed = '';
  private rested = '';
  /** The tiles changed and the plan did not follow yet. */
  private waiting = false;
  private plannedAt = 0;
  private planTime = 0;

  constructor(
    private readonly engine: Engine,
    private readonly camera: Camera,
    private readonly meter: Meter,
    private readonly events: Events,
  ) {
    this.planner = engine;
    this.handles = new Handles(camera, () => this.targets);
  }

  private get edge(): number {
    return this.engine.status().edge;
  }

  /** The start and the finish are the same tile. */
  get single(): boolean {
    return this.a.x === this.b.x && this.a.y === this.b.y;
  }

  /** A finger is on a handle, or the mouse pulls. */
  get busy(): boolean {
    return this.held !== null || this.stroke !== null;
  }

  get point(): boolean {
    return this.tool?.shape === Shape.point;
  }

  /** `stay` leaves the ground or the underground as it is. */
  pick(tool: Tool | null, stay = false): void {
    this.tool = tool;
    this.clear();
    this.aimed = this.rested = '';
    if (!stay) this.showUnderground(tool?.underground === 1);
  }

  /** Forget the tiles. The tool stays. */
  cancel(): void {
    this.clear();
  }

  /** The map turned: every tile has another place. The plan stays on the same land. */
  turned(place: (before: Place) => Place): void {
    this.aimed = this.rested = '';
    // a plan for the whole map has no tile to move
    if (!this.targets) return this.again();
    // the first tile of a square is another one of its corners then
    const size = this.tool!.tool === Known.highway ? 2 : this.tool!.size;
    const first = (at: Place): Place => {
      const [one, other] = [place(at), place({ x: at.x + size - 1, y: at.y + size - 1 })];
      return { x: Math.min(one.x, other.x), y: Math.min(one.y, other.y) };
    };
    [this.a, this.b, this.stuck] = [first(this.a), first(this.b), null];
    this.aim();
    this.compute();
  }

  showUnderground(underground: boolean): void {
    if (this.underground === underground) return;
    this.underground = underground;
    this.events.showUnderground(underground);
    // the water has another surface there, and the bulldozer another plan
    if (this.plan) this.select(this.a, this.b);
  }

  /** The land shows another surface, or the plan needs other numbers: plan the same tiles again. */
  again(): void {
    this.rested = '';
    if (!this.plan) return;
    if (this.targets) this.aim();
    this.compute();
  }

  /** The plan of a tool for the whole map. */
  selectAll(): void {
    if (this.tool?.shape === WHOLE_MAP) this.select(...this.both({ x: 0, y: 0 }));
  }

  // ---- fingers ----

  tap(x: number, y: number): void {
    if (!this.tool || this.tool.shape === WHOLE_MAP) return;
    this.stuck = null;
    const place = this.locate(...this.camera.toCity(x, y));
    if (!place) return;
    if (this.point) this.select(...this.both(this.origin(place)));
    else if (this.plan) this.select(this.a, this.stick(place));
    else this.select(...this.both(this.stick(place)));
  }

  grab(x: number, y: number): boolean {
    const knob = this.targets && this.handles.hit(x, y);
    if (!knob) return false;
    // before there is a finish, the start takes the finish with it
    const first = !this.point && this.single;
    this.held = { part: first && knob.part === 'a' ? 'ab' : knob.part, first, start: [x, y], finger: [x, y], moved: false };
    this.stuck = null;
    this.handles.grab(knob, x, y);
    return true;
  }

  pull(x: number, y: number): void {
    if (!this.held) return;
    this.held.finger = [x, y];
    this.held.moved = true;
  }

  drop(moved: boolean, x: number, y: number): void {
    if (!this.held) return;
    const { first } = this.held;
    if (moved) this.follow();
    this.held = null;
    this.handles.drop();
    if (this.waiting) this.compute();
    // a tap on the knob while the finish is open means the tile under it
    if (!moved && first) this.tap(x, y);
  }

  // ---- the mouse: a pull plans, and its end builds ----

  /** The screen for a mouse has no handles. */
  set direct(direct: boolean) {
    this.handles.off = direct;
    this.handles.revision++;
    [this.pointer, this.over] = [null, null];
    this.pick(null);
  }

  /** The mouse moved over the map, or left it. */
  hover(at: Point | null): void {
    this.pointer = at;
  }

  /** The mouse went down. False when there is no land. */
  press(x: number, y: number): boolean {
    if (!this.tool || this.tool.shape === WHOLE_MAP) return false;
    this.pointer = [x, y];
    const place = this.locate(...this.camera.toCity(x, y));
    if (!place) return false;
    this.waits = false;
    const start = (this.stroke = this.target(place));
    this.select(start, start);
    return true;
  }

  /** The mouse went up: do what the plan shows. */
  release(x: number, y: number): void {
    if (!this.stroke) return;
    this.pointer = [x, y];
    this.pullStroke();
    this.stroke = null;
    this.compute();
    this.settle(true);
  }

  /** The player takes the pull back. */
  abort(): void {
    if (!this.stroke) return;
    this.stroke = null;
    this.clear();
    this.rested = this.aimed;
  }

  /** The player chose: build. */
  accept(): void {
    this.waits = false;
    this.settle(false);
  }

  /** Use a tool on one tile, and put it away. */
  once(tool: Tool, place: Place): void {
    this.tool = tool;
    this.select(place, place);
    this.settle(false);
    this.pick(null, true);
  }

  private settle(asks: boolean): void {
    const { plan, tool } = this;
    if (!plan || !tool) return;
    const own = this.planner === this.engine;
    if (plan.state === PlanState.question || (asks && own && tool.tool === Known.tunnel && plan.state === PlanState.ready)) {
      this.waits = true;
      return this.events.asks();
    }
    if (plan.state === PlanState.refused) {
      this.events.heard(plan.sounds, tool);
      this.events.say(reasonText(plan.reason, tool.tool));
    } else {
      // a sign keeps its tile while the player writes
      this.waits = tool.tool === SIGN;
      this.confirm();
      if (this.waits) return;
    }
    if (this.plan) this.clear();
    this.rested = this.aimed;
  }

  /** What a place means for the tool: the first tile of a building, or the tile. */
  private target(place: Point): Place {
    return this.point ? this.origin(place) : this.whole({ x: Math.floor(place[0]), y: Math.floor(place[1]) });
  }

  private pullStroke(): void {
    const place = this.locate(...this.camera.toCity(...this.pointer!), 'b');
    if (!place) return;
    const to = this.target(place);
    this.move(this.point ? to : this.stroke!, to);
  }

  private followMouse(): void {
    const { pointer, tool } = this;
    const at = pointer && this.camera.toCity(...pointer);
    this.over = at && this.engine.tileAt(...at);
    if (this.stroke) return this.pullStroke();
    if (!tool || !this.point || this.waits) return;
    const place = at && this.locate(...at);
    const to = place && this.target(place);
    const aimed = to ? `${to.x} ${to.y} ${this.underground}` : '';
    if (this.aimed === aimed && this.plan) return;
    this.aimed = aimed;
    if (this.rested && this.rested === aimed) return;
    this.rested = '';
    if (to) this.place(to, to);
    else if (this.plan) this.clear();
  }

  /** Once for each frame: the plan follows the finger, and the map moves at the edge. */
  tick(delta: number, now: number): void {
    if (this.handles.off) {
      this.followMouse();
      if (this.waiting && now - this.plannedAt >= this.planTime * PLAN_SHARE) this.compute();
      return;
    }
    if (!this.held) return;
    this.scroll(delta);
    if (this.held.moved) this.follow();
    if (this.waiting && now - this.plannedAt >= this.planTime * PLAN_SHARE) this.compute();
  }

  private scroll(delta: number): void {
    const { finger, start } = this.held!;
    const [x, y] = this.handles.follow(...finger);
    const { free } = this.handles;
    const push = (at: number, low: number, high: number, width: number): number =>
      at < low + width ? 1 - Math.max(0, at - low) / width : at > high - width ? -(1 - Math.max(0, high - at) / width) : 0;
    const speed = (at: number, low: number, high: number, own: number, whole: number, went: number): number => {
      const part = push(at, low, high, HANDLE.edge) || push(own, 0, whole, HANDLE.screenEdge);
      return part * went < -HANDLE.toward * Math.abs(part) ? part * HANDLE.scroll * delta : 0;
    };
    const dx = speed(x, free.left, free.right, finger[0], this.camera.width, finger[0] - start[0]);
    const dy = speed(y, free.top, free.bottom, finger[1], this.camera.height, finger[1] - start[1]);
    if (!dx && !dy) return;
    this.camera.pan(dx, dy);
    this.held!.moved = true;
  }

  /** Move the held target to the finger. */
  private follow(): void {
    const { part, finger } = this.held!;
    const [x, y] = this.handles.follow(...finger);
    const place = this.locate(...this.camera.toCity(x, y), part === 'ab' ? 'a' : part);
    if (!place) return;

    if (this.point) {
      const half = this.tool!.size / 2;
      const away = Math.max(Math.abs(place[0] - this.a.x - half), Math.abs(place[1] - this.a.y - half));
      if (away >= HANDLE.stickyBuilding) this.move(...this.both(this.origin(place)));
      return;
    }
    const tile = this.stick(place);
    this.move(part === 'b' ? this.a : tile, part === 'a' ? this.b : tile, part === 'a' ? 'a' : 'b');
  }

  // ---- tiles ----

  /** The tile under a point of the city, with the part inside it. Outside the
   * land, the last one on the way from the target `part`. */
  private locate(x: number, y: number, part?: Part): Point | null {
    let tile = this.engine.tileAt(x, y);

    if (!tile && part && this.targets) {
      const corners = this.targets.corners(part);
      const [fromX, fromY] = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis]!, 0) / 4) as Point;
      const [toX, toY] = [x, y];
      let [low, high] = [0, 1];
      for (let turn = 0; turn < 8; turn++) {
        const middle = (low + high) / 2;
        const found = this.engine.tileAt(fromX + (toX - fromX) * middle, fromY + (toY - fromY) * middle);
        if (found) [low, tile] = [middle, found];
        else high = middle;
      }
      [x, y] = [fromX + (toX - fromX) * low, fromY + (toY - fromY) * low];
    }
    if (!tile) return null;

    const [top, right, bottom, left] = this.engine.tileCorners(tile.x, tile.y) as [Point, Point, Point, Point];
    const alongX = [0, 1].map((axis) => (right[axis]! - top[axis]! + bottom[axis]! - left[axis]!) / 2) as Point;
    const alongY = [0, 1].map((axis) => (left[axis]! - top[axis]! + bottom[axis]! - right[axis]!) / 2) as Point;
    const [dx, dy] = [x - (top[0] + right[0] + bottom[0] + left[0]) / 4, y - (top[1] + right[1] + bottom[1] + left[1]) / 4];
    const area = alongX[0] * alongY[1] - alongX[1] * alongY[0] || 1;
    const inside = (value: number): number => Math.min(0.999, Math.max(0, 0.5 + value / area));
    return [tile.x + inside(dx * alongY[1] - dy * alongY[0]), tile.y + inside(alongX[0] * dy - alongX[1] * dx)];
  }

  /** The tile, but the one before while the finger is only a little past its border. */
  private stick([x, y]: Point): Place {
    const keep = (at: number, before: number | undefined): number =>
      before !== undefined && at > before - HANDLE.sticky && at < before + 1 + HANDLE.sticky ? before : Math.floor(at);
    this.stuck = { x: keep(x, this.stuck?.x), y: keep(y, this.stuck?.y) };
    return this.whole(this.stuck);
  }

  /** The first tile of the 2 by 2 section of a highway. */
  private whole({ x, y }: Place): Place {
    return this.tool!.tool === Known.highway ? { x: x - (x % 2), y: y - (y % 2) } : { x, y };
  }

  /** The first tile of a building whose middle is at a place. */
  private origin([x, y]: Point): Place {
    const { size } = this.tool!;
    const limit = (value: number): number => Math.min(this.edge - size, Math.max(0, Math.round(value - size / 2)));
    return { x: limit(x), y: limit(y) };
  }

  private both(place: Place): [Place, Place] {
    return [place, place];
  }

  private move(a: Place, b: Place, moved: Part = 'b'): void {
    const same = (one: Place, other: Place): boolean => one.x === other.x && one.y === other.y;
    [a, b] = this.limit(a, b, moved);
    if (!same(a, this.a) || !same(b, this.b)) this.place(a, b);
  }

  /** The land tools take a small area at a time. */
  private limit(a: Place, b: Place, moved: Part): [Place, Place] {
    const { tool } = this.tool!;
    this.limited = false;
    // the terrain editor takes any area
    if (this.planner !== this.engine || tool < Known.level || tool > Known.lower) return [a, b];
    const [fixed, free] = moved === 'b' ? [a, b] : [b, a];
    const near = (value: number, middle: number): number => Math.min(middle + LAND_SIDE - 1, Math.max(middle - LAND_SIDE + 1, value));
    const kept = { x: near(free.x, fixed.x), y: near(free.y, fixed.y) };
    this.limited = kept.x !== free.x || kept.y !== free.y;
    return moved === 'b' ? [a, kept] : [kept, b];
  }

  private place(a: Place, b: Place): void {
    [this.a, this.b, this.answers, this.waiting] = [a, b, {}, true];
    this.aim();
  }

  private select(a: Place, b: Place): void {
    this.place(...this.limit(a, b, 'b'));
    this.compute();
  }

  private clear(): void {
    [this.plan, this.targets, this.held, this.answers, this.waiting, this.limited, this.waits] = [null, null, null, {}, false, false, false];
    this.handles.drop();
    this.version++;
    this.events.changed();
  }

  /** Put the handles at the tiles. */
  private aim(): void {
    if (this.tool!.shape === WHOLE_MAP) return;
    const { size } = this.tool!;
    const corners = (place: Place): Point[] => {
      const last = (at: number): number => Math.min(this.edge - 1, at + size - 1);
      return ([[place.x, place.y], [last(place.x), place.y], [last(place.x), last(place.y)], [place.x, last(place.y)]] as Point[]).map(
        ([x, y], corner) => this.engine.tileCorners(x, y)[corner]!,
      );
    };
    const [a, b] = [corners(this.a), corners(this.b)];
    this.targets = {
      parts: this.point ? ['a'] : ['a', 'b'],
      size,
      single: this.single,
      corners: (part) => (part === 'a' ? a : b),
      middles: this.targets?.middles ?? new Float64Array(),
      version: ++this.version,
    };
  }

  // ---- plans ----

  private get request(): [number, Place, Place, Answers] {
    const { tool, size } = this.tool!;
    // the engine names a building of 3 or 4 tiles by its second tile
    const place = (at: Place): Place => (this.point && size > 2 ? { x: at.x + 1, y: at.y + 1 } : at);
    return [tool, place(this.a), place(this.b), { ...this.answers, underground: this.underground && tool === Known.demolish }];
  }

  private compute(): void {
    const start = performance.now();
    const unit = unitOf(this.tool) !== null || this.tool!.tool === SIGN;
    const plan = unit ? tilePlan(this.a, this.tool!.tool === SIGN ? this.engine.signAt(this.a.x, this.a.y).reason : 0) : this.planner.plan(...this.request);
    this.corners = unit ? Float64Array.from(this.engine.tileCorners(this.a.x, this.a.y).flat()) : this.engine.planCorners();
    this.planTime = performance.now() - start;
    this.plannedAt = start;
    this.meter.plan.add(this.planTime);
    this.waiting = false;
    this.plan = plan;
    const middles = new Float64Array(plan.tiles.length * 2);
    for (let tile = 0; tile < plan.tiles.length; tile++) {
      for (let corner = 0; corner < 8; corner++) middles[tile * 2 + (corner % 2)]! += this.corners[tile * 8 + corner]! / 4;
    }
    ++this.version;
    if (this.targets) Object.assign(this.targets, { middles, version: this.version });
    this.events.changed();
  }

  /** The funds of the city changed while a plan shows. */
  fundsChanged(funds: number): void {
    if (!this.tool || this.tool.tool < 0) return;
    if (this.plan && !this.held && this.plan.state !== PlanState.question && funds < this.plan.cost !== (this.plan.reason === 1)) {
      if (this.plan.state === PlanState.ready || this.plan.reason === 1) this.compute();
    }
  }

  /** The answer to the bridge or the connection of the plan. */
  answer(value: number): void {
    if (!this.plan) return;
    if (this.plan.question === PlanQuestion.bridge) this.answers = { ...this.answers, bridge: value };
    else if (this.plan.question === PlanQuestion.connection) this.answers = { ...this.answers, connection: value };
    this.compute();
  }

  /** Ask again. */
  forgetAnswers(): void {
    this.answers = {};
    this.compute();
  }

  confirm(): void {
    const shown = this.plan;
    if (!this.tool || !shown || shown.state !== PlanState.ready) return;
    const unit = unitOf(this.tool);
    if (unit !== null) {
      // a refused unit keeps its place, so that the player can move it
      if (this.events.send(unit, this.a)) this.clear();
      return;
    }
    if (this.tool.tool === SIGN) return this.events.sign(this.a);
    const start = performance.now();
    // time runs on, so the city can differ from the plan on the screen
    const now = this.planner.plan(...this.request);

    if (now.state !== PlanState.ready || now.cost !== shown.cost) {
      this.compute();
      this.events.heard(now.sounds, this.tool);
      this.events.say(PLAN_CHANGED);
      return;
    }

    const { tool, request } = this;
    const built = this.planner.build(...request);
    this.meter.build.add(performance.now() - start);
    this.events.heard(built.sounds, this.tool);

    if (built.state === PlanState.ready) {
      this.clear();
      // an empty text takes an older message away
      this.events.say(BUILT_NOTICES[built.notice] ?? '');
      this.events.noticed(built.notice, shown.tiles[0]);
    } else this.events.say(REFUSED_BUILD[built.reason] ?? reasonText(built.reason, tool.tool));
    this.events.built();
    if (built.state === PlanState.ready) this.events.placed(tool, request[2]);
  }

  /** The building that the plan puts on the map, for its picture: its sprite and first tile. */
  get ghost(): { sprite: number; left: number; bottom: number } | null {
    const { plan, targets, tool } = this;
    if (!plan || !targets || !tool || !this.point || tool.tool === Known.tunnel || tool.group < 0) return null;
    if (plan.tiles.length !== tool.size ** 2 || this.waiting) return null;
    const { value } = plan.tiles[0]!;
    // these change what stands there, and give the old building when they cannot
    if ((tool.tool === Known.ramp || tool.tool === Known.railToSubway) && plan.state !== PlanState.ready) return null;
    const corners = targets.corners('a');
    return { sprite: 1000 + value, left: corners[3]![0], bottom: corners[2]![1] + 1 };
  }
}

/** The place of a unit or a sign. The engine tells only when a unit goes whether it can. */
const tilePlan = ({ x, y }: Place, reason: number): Plan => ({
  state: reason ? PlanState.refused : PlanState.ready,
  reason,
  question: PlanQuestion.none,
  notice: 0,
  cost: 0,
  funds: 0,
  placed: 1,
  refused: 0,
  affected: 0,
  residents: 0,
  span: 0,
  optionCount: 0,
  options: [],
  sounds: [],
  tiles: [{ x, y, mark: reason ? Mark.refused : Mark.placed, reason, value: 0 }],
});
