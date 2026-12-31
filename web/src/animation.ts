// The moving pictures: water, traffic, and parts of buildings. Their file comes after
// the first picture of the city, and the page unpacks it a little in each frame.
// Without it the still pictures stay.
import { FRAMES_PER_SECOND, type Engine } from './engine';

const FILE = 'animation.bin';
/** Unpacking four takes about 3 ms. */
const DECODED_AT_ONCE = 4;
/** Every moving picture has this many frames. */
export const FRAMES = 8;
const FRAME_MS = 1000 / FRAMES_PER_SECOND;

export class Animation {
  private bundle: ArrayBuffer | null = null;
  private loading = false;
  private decoded = 0;
  private ready = false;
  private time = 0;

  constructor(
    private readonly engine: Engine,
    private on: boolean,
  ) {
    window.addEventListener('online', () => void this.load());
  }

  turn(on: boolean): void {
    this.on = on;
    void this.load();
  }

  /** Fetch the file. After a failure, the next try is when the network comes back. */
  async load(): Promise<void> {
    if (!this.on || this.ready || this.bundle || this.loading) return;
    this.loading = true;
    try {
      const response = await fetch(FILE);
      if (response.ok) this.bundle = await response.arrayBuffer();
    } catch {
      // the still pictures stay
    }
    this.loading = false;
  }

  /** Once for each frame. `still`: nothing moves the map. As in the desktop version,
   * the pictures stand while the time of the city stands, and while a finger moves the map. */
  tick(delta: number, still: boolean, running: boolean): void {
    if (!this.on || !still) return;
    if (this.ready) {
      if (running) this.time += delta;
    } else if (this.bundle) {
      const count = this.engine.decodeAnimations(this.bundle, this.decoded, DECODED_AT_ONCE);
      this.decoded += DECODED_AT_ONCE;
      if (this.decoded < count) return;
      [this.ready, this.bundle] = [true, null];
    }
  }

  /** The frame to show now. Frame 0 is the still picture. */
  get frame(): number {
    return this.on && this.ready ? Math.floor(this.time / FRAME_MS) % FRAMES : 0;
  }

  /** For the checks in docs/web-port. */
  get facts(): { on: boolean; ready: boolean; decoded: number } {
    return { on: this.on, ready: this.ready, decoded: this.decoded };
  }
}
