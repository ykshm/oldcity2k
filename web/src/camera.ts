// Where the screen looks at the city. Positions are in large pixels (the pixels
// of the large graphics); the zoom is in CSS pixels per large pixel.
import type { View } from './engine';

export const MAX_ZOOM = 4;
/** The large pixels per pixel of the small, medium and large graphics. */
export const DIVISOR = [4, 2, 1] as const;
/** The highest zoom of the small and the medium graphics, as in `camera.rs`. */
const LIMITS = [0.25, 0.5] as const;
/** The stops of the zoom buttons. */
const STOPS = [1 / 6, 1 / 4, 1 / 2, 1, 2, 3, 4];
const GLIDE_MS = 220;
/** How far a flick runs on: its speed falls to a third in this time. */
const FLICK_MS = 200;
/** The highest speed of a flick, in CSS pixels per millisecond. */
const FLICK_MOST = 1.8;
const FLICK_START = 0.15;
const FLICK_END = 0.02;
const NEAR = 1e-6;

/** How much of each side of the screen something covers, in CSS pixels. */
export interface Covered {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
}

interface Place {
  x: number;
  y: number;
  zoom: number;
}

/** A point of the city that stays at a point of the screen while the zoom changes. */
interface Anchor {
  cityX: number;
  cityY: number;
  x: number;
  y: number;
}

export class Camera implements Place {
  x = 0;
  y = 0;
  zoom = 2;
  /** The screen in CSS pixels, and the density of its pixels. */
  width = 1;
  height = 1;
  density = 1;
  /** The point of the screen that shows (x, y): the middle of the uncovered map. */
  middleX = 0;
  middleY = 0;
  /** The part of the width and of the height that nothing covers. */
  shownWidth = 1;
  shownHeight = 1;
  /** Fingers or a glide are changing the zoom. */
  pinching = false;
  /** A finger is on the map. */
  held = false;
  /** Each change adds one. */
  revision = 0;

  private glide: { from: Place; to: Place; time: number; length: number; anchor?: Anchor } | null = null;
  private flick: { x: number; y: number } | null = null;
  private center = { x: 0, y: 0 };
  private reach = { x: 1, y: 1 };

  /** Take another city, and look at its middle. `corners` are the outer corners of the land. */
  enter(corners: [number, number][]): void {
    this.stop();
    this.land(corners);
    Object.assign(this, this.center);
    this.clamp();
  }

  /** The outer corners of the land moved. */
  land(corners: [number, number][]): void {
    const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.center = { x: (left + right) / 2, y: (top + bottom) / 2 };
    this.reach = { x: (right - left) / 2, y: (bottom - top) / 2 };
  }

  /** The middle of the land. */
  get landMiddle(): [number, number] {
    return [this.center.x, this.center.y];
  }

  get moving(): boolean {
    return this.held || this.glide !== null || this.flick !== null;
  }

  get changingZoom(): boolean {
    return this.pinching || this.glide !== null;
  }

  resize(width: number, height: number, density: number, { top, bottom, left = 0, right = 0 }: Covered): void {
    const [shownWidth, shownHeight] = [width - left - right, height - top - bottom];
    Object.assign(this, { width, height, density, shownWidth, shownHeight, middleX: left + shownWidth / 2, middleY: top + shownHeight / 2 });
    this.clamp();
  }

  /** Something covers more or less of the same screen: what was in the middle glides to the new middle. */
  cover(covered: Covered): void {
    const { x, y, middleX, middleY } = this;
    this.stop();
    this.resize(this.width, this.height, this.density, covered);
    if (this.middleX === middleX && this.middleY === middleY) return;
    const to = { x: this.x, y: this.y, zoom: this.zoom };
    this.x = x + (this.middleX - middleX) / this.zoom;
    this.y = y + (this.middleY - middleY) / this.zoom;
    this.glideTo(to, GLIDE_MS);
  }

  /** The lowest zoom: it shows the whole city, if possible with whole pixels. */
  get minimum(): number {
    const fit = Math.min(LIMITS[0], this.shownWidth / (this.reach.x * 2), (this.middleY * 2) / (this.reach.y * 2));
    const whole = Math.floor(fit * DIVISOR[0] * this.density + NEAR) / (DIVISOR[0] * this.density);
    return whole >= fit * 0.8 ? whole : fit * 0.96;
  }

  /** The graphics size for the zoom. During a pinch it stays a little longer, so that it does not flicker. */
  view(current: View): View {
    const pick = (slack: number): View => (this.zoom <= LIMITS[0] * slack + NEAR ? 0 : this.zoom <= LIMITS[1] * slack + NEAR ? 1 : 2);
    if (!this.changingZoom) return pick(1);
    const [low, high] = [pick(1.15), pick(0.9)];
    return current < low ? low : current > high ? high : current;
  }

  /** The nearest zoom at which each pixel of the graphics covers the same number of screen pixels. */
  private crisp(zoom: number): number {
    const unit = this.density * (zoom <= LIMITS[0] ? DIVISOR[0] : zoom <= LIMITS[1] ? DIVISOR[1] : DIVISOR[2]);
    return Math.min(MAX_ZOOM, Math.max(this.minimum, Math.max(1, Math.round(zoom * unit)) / unit));
  }

  goTo(x: number, y: number): void {
    Object.assign(this, { x, y });
    this.clamp();
  }

  toCity(x: number, y: number): [number, number] {
    return [this.x + (x - this.middleX) / this.zoom, this.y + (y - this.middleY) / this.zoom];
  }

  toScreen(x: number, y: number): [number, number] {
    return [(x - this.x) * this.zoom + this.middleX, (y - this.y) * this.zoom + this.middleY];
  }

  /** The map runs on after a flick. */
  get flicking(): boolean {
    return this.flick !== null;
  }

  pan(dx: number, dy: number): void {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
  }

  /** Zoom and keep the point of the city under (x, y). */
  zoomAt(zoom: number, x: number, y: number): void {
    Object.assign(this, this.around(Math.min(MAX_ZOOM, Math.max(this.minimum, zoom)), x, y));
    this.clamp();
  }

  /** One step of the zoom buttons, or of the wheel: then the point of the city at `at` stays there. */
  step(direction: 1 | -1, at?: readonly [number, number]): boolean {
    const from = this.glide?.to.zoom ?? this.zoom;
    const stops = [this.minimum, ...STOPS.filter((stop) => stop > this.minimum * 1.2).map((stop) => this.crisp(stop))];
    const next = direction > 0 ? stops.find((stop) => stop > from * 1.05) : stops.reverse().find((stop) => stop < from / 1.05);
    if (next === undefined) return false;
    this.flick = null;
    if (!at) this.glideTo(this.around(next, this.middleX, this.middleY), GLIDE_MS);
    else {
      const [x, y] = at;
      const before = this.glide?.anchor;
      // the next steps of the wheel keep the same point
      const [cityX, cityY] = before && before.x === x && before.y === y ? [before.cityX, before.cityY] : this.toCity(x, y);
      const anchor = { cityX, cityY, x, y };
      this.glideTo(this.anchored(next, anchor), GLIDE_MS, anchor);
    }
    return true;
  }

  /** After a pinch: go on to the nearest even zoom. */
  settle(x: number, y: number): void {
    const zoom = this.crisp(this.zoom);
    if (Math.abs(zoom - this.zoom) > NEAR) this.glideTo(this.around(zoom, x, y), GLIDE_MS / 2);
  }

  /** Run on with a speed in CSS pixels per millisecond. */
  flickBy(x: number, y: number): void {
    const speed = Math.hypot(x, y);
    const part = Math.min(1, FLICK_MOST / speed);
    if (speed > FLICK_START) this.flick = { x: x * part, y: y * part };
  }

  stop(): void {
    this.glide = null;
    this.flick = null;
  }

  /** Be at once where the glide goes, and end a flick. */
  finish(): void {
    if (this.glide) Object.assign(this, this.glide.to);
    this.stop();
    this.clamp();
  }

  tick(delta: number): void {
    if (this.flick) {
      this.pan(this.flick.x * delta, this.flick.y * delta);
      const rest = Math.exp(-delta / FLICK_MS);
      this.flick.x *= rest;
      this.flick.y *= rest;
      if (Math.hypot(this.flick.x, this.flick.y) < FLICK_END) this.flick = null;
    }
    if (this.glide) {
      const { from, to, length } = this.glide;
      this.glide.time += delta;
      const part = Math.min(1, this.glide.time / length);
      const eased = 1 - (1 - part) ** 3;
      this.x = from.x + (to.x - from.x) * eased;
      this.y = from.y + (to.y - from.y) * eased;
      this.zoom = part === 1 ? to.zoom : from.zoom + (to.zoom - from.zoom) * eased;
      if (this.glide.anchor) Object.assign(this, this.anchored(this.zoom, this.glide.anchor));
      if (part === 1) this.glide = null;
      this.clamp();
    }
  }

  private around(zoom: number, x: number, y: number): Place {
    const [cityX, cityY] = this.toCity(x, y);
    return this.anchored(zoom, { cityX, cityY, x, y });
  }

  /** The place at which a zoom shows an anchor where it is. */
  private anchored(zoom: number, { cityX, cityY, x, y }: Anchor): Place {
    return { zoom, x: cityX - (x - this.middleX) / zoom, y: cityY - (y - this.middleY) / zoom };
  }

  private glideTo(to: Place, length: number, anchor?: Anchor): void {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      Object.assign(this, to);
      this.clamp();
    } else {
      this.glide = { from: { x: this.x, y: this.y, zoom: this.zoom }, to, time: 0, length, ...(anchor && { anchor }) };
    }
  }

  /** Keep (x, y) on the diamond of the land, and near its center when most of it shows. */
  private clamp(): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(this.minimum, this.zoom));
    const shown = this.shownWidth / this.zoom / (this.reach.x * 2);
    const part = Math.min(1, Math.max(0.1, 1.15 - shown));
    const [x, y] = [(this.x - this.center.x) / this.reach.x, (this.y - this.center.y) / this.reach.y];
    const limit = (value: number): number => Math.min(part, Math.max(-part, value));
    const [down, up] = [limit(x + y), limit(x - y)];
    this.x = this.center.x + ((down + up) / 2) * this.reach.x;
    this.y = this.center.y + ((down - up) / 2) * this.reach.y;
    this.revision++;
  }
}
