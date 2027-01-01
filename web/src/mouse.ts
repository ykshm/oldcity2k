// The mouse on the map of the screen for a mouse. Fingers stay with input.ts.
import type { Camera } from './camera';

/** A press that moves less than this is a click. */
const SLOP = 4;
/** A wheel with steps sends at least this much at once; smaller amounts add up to it. */
const WHEEL_STEP = 50;
const LINE = 40;
const PAUSE_MS = 200;
const [LEFT, MIDDLE, RIGHT] = [0, 1, 2];
const RIGHT_HELD = 2;

export interface MouseActions {
  /** The screen for a mouse shows. */
  on(): boolean;
  /** The left button takes the map now, and not the tool. */
  moves(event: PointerEvent): boolean;
  /** The left button went down on the map: true when a tool begins to work there. */
  press(x: number, y: number): boolean;
  release(x: number, y: number): void;
  abort(): void;
  hover(at: [number, number] | null): void;
  /** A click of the left button that no tool takes. */
  click(x: number, y: number, shift: boolean): void;
  rightClick(x: number, y: number): void;
  middleClick(x: number, y: number): void;
}

export class Mouse {
  /** The map moves with the mouse. */
  pans = false;
  private drag: { id: number; button: number; x: number; y: number; lastX: number; lastY: number; builds: boolean; moved: boolean; dead: boolean } | null = null;
  private turned = 0;
  private turnedAt = -Infinity;
  private still = 0;

  constructor(
    map: HTMLElement,
    private readonly camera: Camera,
    private readonly actions: MouseActions,
  ) {
    const own = (run: (event: PointerEvent) => void) => (event: PointerEvent) => {
      if (actions.on() && event.pointerType !== 'touch') run(event);
    };
    map.addEventListener('pointerdown', own((event) => this.down(map, event)));
    map.addEventListener('pointermove', own((event) => this.move(event)));
    map.addEventListener('pointerup', own((event) => this.up(event)));
    map.addEventListener('pointercancel', own(() => this.end()));
    map.addEventListener('pointerleave', own(() => this.drag || actions.hover(null)));
    // no scrolling with the middle button
    map.addEventListener('mousedown', (event) => event.button === MIDDLE && event.preventDefault());
    map.addEventListener('wheel', (event) => this.wheel(event), { passive: false });
    window.addEventListener('blur', () => this.end());
  }

  /** Take the drag back: the rest of it does nothing. True when a tool worked. */
  cancel(): boolean {
    if (!this.drag?.builds) return false;
    Object.assign(this.drag, { builds: false, dead: true });
    this.actions.abort();
    return true;
  }

  private end(): void {
    this.cancel();
    this.drag = null;
    this.letGo();
  }

  private letGo(): void {
    this.pans = false;
    this.camera.held = false;
  }

  private down(map: HTMLElement, event: PointerEvent): void {
    if (this.drag) return;
    const { offsetX: x, offsetY: y } = event;
    map.setPointerCapture(event.pointerId);
    // the way to click with the right button on a Mac with one button
    const button = event.button === LEFT && event.ctrlKey ? RIGHT : event.button;
    this.camera.stop();
    const builds = button === LEFT && !this.actions.moves(event) && this.actions.press(x, y);
    this.drag = { id: event.pointerId, button, x, y, lastX: x, lastY: y, builds, moved: false, dead: false };
  }

  private move(event: PointerEvent): void {
    const { drag } = this;
    const { offsetX: x, offsetY: y, buttons } = event;
    this.actions.hover([x, y]);
    if (!drag || drag.dead) return;
    // with the left button down, the right one comes as a movement
    if (drag.builds && buttons & RIGHT_HELD) return void this.cancel();
    drag.moved ||= Math.hypot(x - drag.x, y - drag.y) > SLOP;
    if (!drag.builds && drag.moved) {
      this.pans = this.camera.held = true;
      this.camera.pan(x - drag.lastX, y - drag.lastY);
    }
    [drag.lastX, drag.lastY] = [x, y];
  }

  private up({ offsetX: x, offsetY: y, shiftKey }: PointerEvent): void {
    const { drag, actions } = this;
    this.drag = null;
    this.letGo();
    if (!drag || drag.dead) return;
    if (drag.builds) actions.release(x, y);
    else if (drag.moved) return;
    else if (drag.button === LEFT) actions.click(x, y, shiftKey);
    else if (drag.button === RIGHT) actions.rightClick(x, y);
    else if (drag.button === MIDDLE) actions.middleClick(x, y);
  }

  private wheel(event: WheelEvent): void {
    if (!this.actions.on()) return;
    event.preventDefault();
    const { offsetX: x, offsetY: y, timeStamp } = event;
    const amount = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * LINE;
    // two fingers on a touch pad
    if (event.ctrlKey && Math.abs(amount) < WHEEL_STEP) {
      this.camera.stop();
      this.camera.zoomAt(this.camera.zoom * Math.exp(-amount / 100), x, y);
      clearTimeout(this.still);
      this.still = window.setTimeout(() => this.camera.settle(x, y), PAUSE_MS);
      return;
    }
    if (timeStamp - this.turnedAt > PAUSE_MS || amount * this.turned < 0) this.turned = 0;
    this.turnedAt = timeStamp;
    this.turned += amount;
    if (Math.abs(this.turned) < WHEEL_STEP) return;
    this.camera.step(this.turned < 0 ? 1 : -1, [x, y]);
    this.turned = 0;
  }
}
