// The shake of the map in an earthquake, as earthquake_offsets in
// native/core/view/src/effects.rs and city_effect_timing.gd give it. Only the
// picture moves: a touch finds the same tile as before.
const FRAMES_PER_SECOND = 15;
const SECONDS = 4;
const RISE_SECONDS = 0.4;
const FADE_SECONDS = 1.5;
/** The farthest offset in CSS pixels, and in pixels of the city when the zoom is more than 1. */
const DISTANCE = 8;
/** Side and up offsets, as parts of the distance. */
const PATTERN: readonly (readonly [number, number])[] = [
  [1, 0],
  [-0.7, 0.25],
  [0.85, -0.2],
  [-1, 0],
  [0.6, 0.3],
  [-0.9, -0.25],
  [1, 0.15],
  [-0.65, 0],
  [0.8, -0.3],
  [-0.95, 0.2],
];
const FRAMES = SECONDS * FRAMES_PER_SECOND;

export class Shake {
  /** Milliseconds since the start. */
  private time = Infinity;

  start(): void {
    this.time = 0;
  }

  stop(): void {
    this.time = Infinity;
  }

  /** The offset now, in pixels of the screen, and `delta` milliseconds pass. */
  tick(delta: number, zoom: number, density: number): [number, number] {
    const frame = Math.floor((this.time / 1000) * FRAMES_PER_SECOND);
    this.time += delta;
    if (frame >= FRAMES) return [0, 0];
    // the player asked the phone for less movement
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return [0, 0];
    const seconds = frame / FRAMES_PER_SECOND;
    const rise = Math.min(1, (seconds + 1 / FRAMES_PER_SECOND) / RISE_SECONDS);
    const fade = Math.min(1, (SECONDS - seconds) / FADE_SECONDS);
    const distance = DISTANCE * Math.max(1, zoom) * density * rise * fade;
    // whole pixels keep the picture sharp
    const [x, y] = PATTERN[frame % PATTERN.length]!;
    return [Math.round(x * distance), Math.round(y * distance)];
  }
}
