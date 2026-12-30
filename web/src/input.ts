// Fingers, mouse and wheel on the map. One finger always moves the map, two
// fingers move and zoom it.
import type { Camera } from './camera';

/** A finger that moves less than this still taps. */
const SLOP = 6;
/** The end of a drag that gives a flick its speed, in milliseconds. */
const TRAIL = 90;

interface Point {
  x: number;
  y: number;
}

export function listen(map: HTMLElement, camera: Camera, touched: () => void): void {
  const fingers = new Map<number, Point>();
  let trail: { time: number; span: number; dx: number; dy: number }[] = [];
  let movedAt = 0;
  let start: Point | null = null;
  let pinch: { zoom: number; distance: number; x: number; y: number } | null = null;

  const pair = (): Point & { distance: number } => {
    const [a, b] = [...fingers.values()] as [Point, Point];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };
  const beginPinch = (): void => {
    pinch = { zoom: camera.zoom, ...pair() };
    camera.pinching = true;
    trail = [];
  };
  const remember = (time: number, dx: number, dy: number): void => {
    trail.push({ time, span: time - movedAt, dx, dy });
    movedAt = time;
    trail = trail.filter((step) => time - step.time <= TRAIL);
  };

  map.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    map.setPointerCapture(event.pointerId);
    // a third finger does nothing
    if (fingers.size >= 2) return;
    fingers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    camera.stop();
    camera.held = true;
    touched();
    trail = [];
    movedAt = event.timeStamp;
    if (fingers.size === 2) beginPinch();
    else start = { x: event.offsetX, y: event.offsetY };
  });

  map.addEventListener('pointermove', (event) => {
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    let [dx, dy] = [event.offsetX - finger.x, event.offsetY - finger.y];

    if (pinch) {
      Object.assign(finger, { x: event.offsetX, y: event.offsetY });
      const now = pair();
      camera.pan(now.x - pinch.x, now.y - pinch.y);
      camera.zoomAt((pinch.zoom * now.distance) / pinch.distance, now.x, now.y);
      Object.assign(pinch, { x: now.x, y: now.y });
      return;
    }

    if (start) {
      const distance = Math.hypot(dx, dy);
      if (distance < SLOP) return;
      // begin without a jump: leave out the slop itself
      [dx, dy] = [dx, dy].map((value) => value * (1 - SLOP / distance)) as [number, number];
      start = null;
    }

    camera.pan(dx, dy);
    remember(event.timeStamp, dx, dy);
    Object.assign(finger, { x: event.offsetX, y: event.offsetY });
  });

  const release = (event: PointerEvent): void => {
    if (!fingers.delete(event.pointerId)) return;
    camera.held = fingers.size > 0;

    if (pinch) {
      camera.pinching = false;
      camera.settle(pinch.x, pinch.y);
      pinch = null;
      trail = [];
      // the finger that stays goes on to move the map
      start = [...fingers.values()].map((finger) => ({ ...finger }))[0] ?? null;
      return;
    }

    const live = trail.filter((step) => event.timeStamp - step.time <= TRAIL);
    if (event.type === 'pointerup' && live[0]) {
      const span = Math.max(16, event.timeStamp - live[0].time + live[0].span);
      const sum = (pick: (step: { dx: number; dy: number }) => number): number => live.reduce((total, step) => total + pick(step), 0);
      camera.flickBy(sum((step) => step.dx) / span, sum((step) => step.dy) / span);
    }
    trail = [];
  };
  map.addEventListener('pointerup', release);
  map.addEventListener('pointercancel', release);

  let still = 0;
  map.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      camera.stop();
      touched();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      camera.zoomAt(camera.zoom * Math.exp((-event.deltaY * lines) / 400), event.offsetX, event.offsetY);
      clearTimeout(still);
      const { offsetX, offsetY } = event;
      still = window.setTimeout(() => fingers.size === 0 && camera.settle(offsetX, offsetY), 200);
    },
    { passive: false },
  );
}

/** Keep Safari from zooming, bouncing or reloading the page. */
export function holdPage(): void {
  for (const name of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu']) {
    document.addEventListener(name, (event) => event.preventDefault(), { passive: false });
  }
  document.addEventListener(
    'touchmove',
    (event) => {
      const free = event.target instanceof Element && event.target.closest('[data-scroll]');
      if ((!free || event.touches.length > 1) && event.cancelable) event.preventDefault();
    },
    { passive: false },
  );
}
