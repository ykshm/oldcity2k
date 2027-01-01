// Keeps a second press from a button that only just came under the finger: a strip
// or a sheet goes, and another button lies at the same place (docs/web-port/stage7-small.md). It does nothing
// to the presses of a mouse.

/** A button that comes under the finger after a press takes no other press for this long, in
 * milliseconds: longer than between the two presses of a quick pair. */
const PAIR_MS = 250;
/** The same for a part that came by itself: a finger can already be on its way. */
const MOVED_MS = 400;

/** The last press on a button, where the button was, and when the page had answered it. */
let last: { button: Element | null; area: DOMRect; at: number } | null = null;
/** The parts of the page that came or moved without a press, and when. */
const moved = new Map<Element, number>();
/** The buttons under the fingers that are down. A null is a finger beside every button. */
const held = new Set<Element | null>();
/** The press that goes on is not for the button under it. */
let refused = false;
/** The press comes from a mouse: a pointer that the player sees needs no guard. */
let mouse = false;

const buttonOf = (event: Event): Element | null => (event.target instanceof Element ? event.target.closest('button') : null);

/** `part` came or moved by itself: its buttons wait. */
export function hold(part: Element): void {
  moved.set(part, performance.now());
}

/** What the last press asked for shows only now: its place waits from now on. */
export function renew(): void {
  if (last) last.at = performance.now();
}

/** Half the width of a finger, in pixels. */
const FINGER = 22;

/** Where a second press would follow the first. The dark part beside the board of a tool covers
 * nearly all: only the place of the finger counts there. */
function areaOf(button: Element, { clientX, clientY }: PointerEvent): DOMRect {
  return button.id === 'shade' ? new DOMRect(clientX - FINGER, clientY - FINGER, 2 * FINGER, 2 * FINGER) : button.getBoundingClientRect();
}

function inLast({ clientX, clientY }: PointerEvent): boolean {
  if (!last) return false;
  const { left, right, top, bottom } = last.area;
  return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
}

/** Two choices of one row. The row can move so that the next choice lies where the last one was,
 * and a wrong choice is easy to see and to change: they never wait for each other. */
function sameRow(one: Element | null, other: Element): boolean {
  const row = other.closest('[role=radiogroup]');
  return row !== null && one !== null && row.contains(one);
}

function tooSoon(button: Element, { timeStamp }: PointerEvent): boolean {
  for (const [part, at] of moved) if (timeStamp - at < MOVED_MS && part.contains(button)) return true;
  return last !== null && last.button !== button && !sameRow(last.button, button) && timeStamp - last.at < PAIR_MS;
}

function stop(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** Look at every press before the buttons get it. */
export function guardPresses(): void {
  const options = { capture: true };
  document.addEventListener(
    'pointerdown',
    (event) => {
      mouse = event.pointerType === 'mouse';
      if (mouse) [last, refused] = [null, false];
      if (event.isPrimary) held.clear();
      const button = buttonOf(event);
      held.add(button);
      if (mouse) return;
      // a press somewhere else is a new intention
      if (!inLast(event)) last = null;
      refused = button !== null && tooSoon(button, event);
      if (refused) stop(event);
    },
    options,
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      if (mouse) return;
      const button = buttonOf(event);
      if (button && held.has(button)) {
        // a refused press does not count as one of the new button: the next one waits again
        const press = refused && last ? { ...last, at: event.timeStamp } : { button, area: areaOf(button, event), at: event.timeStamp };
        last = press;
        // the strips follow in the next frame, which can come late
        requestAnimationFrame(() => (press.at = performance.now()));
      }
      if (refused) stop(event);
    },
    options,
  );
  document.addEventListener(
    'click',
    (event) => {
      if (mouse) return;
      const button = buttonOf(event);
      // a click without a pointer comes from the keyboard. One on a button that no finger went
      // to belongs to a button that is gone: some answer already when the finger leaves
      if (button && event.detail > 0 && (refused || !held.has(button))) stop(event);
    },
    options,
  );
}
