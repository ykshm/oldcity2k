// The keyboard of the screen for a mouse. The list that the player sees is KEY_ROWS in
// desk-texts.ts. No key of the browser is taken: only Ctrl + Z has a second key with it.
import type { Desk } from './desk';
import { Speed } from './engine';
import type { InfoPage } from './info';

/** How far the map goes in a millisecond, in CSS pixels, and how many times as far with Shift. */
const SPEED = 0.9;
const FASTER = 3;
/** What moves the map: the direction in which the map shows more. */
const WAYS: Record<string, [number, number]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};
const PAGES: Record<string, InfoPage['id']> = { KeyB: 'budget', KeyO: 'ordinances', KeyG: 'graphs', KeyM: 'maps', KeyN: 'news', KeyP: 'population', KeyI: 'industries' };

export class Keys {
  private readonly held = new Set<string>();
  private fast = false;
  /** The space key is down: the left button moves the map. */
  space = false;
  /** It moved the map, so it does not stop the time. */
  private used = false;
  private readonly stop = new AbortController();

  constructor(private readonly desk: Desk) {
    const { signal } = this.stop;
    window.addEventListener('keydown', (event) => this.down(event), { signal });
    window.addEventListener('keyup', (event) => this.up(event), { signal });
    window.addEventListener('blur', () => this.forget(), { signal });
  }

  end(): void {
    this.forget();
    this.stop.abort();
  }

  forget(): void {
    this.held.clear();
    this.space = false;
  }

  /** The mouse moved the map with the space key down. */
  spent(): void {
    this.used = true;
  }

  /** Runs in each frame. */
  tick(delta: number): void {
    if (!this.held.size) return;
    const { camera } = this.desk.parts;
    const sum = [0, 1].map((axis) => [...this.held].reduce((total, code) => total + WAYS[code]![axis]!, 0)) as [number, number];
    const way = (SPEED * (this.fast ? FASTER : 1) * delta) / (Math.hypot(...sum) || 1);
    camera.stop();
    camera.pan(-sum[0] * way, -sum[1] * way);
  }

  private up({ code, shiftKey }: KeyboardEvent): void {
    this.held.delete(code);
    this.fast = shiftKey;
    if (code !== 'Space' || !this.space) return;
    this.space = false;
    if (!this.used && !this.desk.parts.editor.open) this.desk.parts.ui.togglePause();
  }

  private down(event: KeyboardEvent): void {
    const { desk } = this;
    const { target, code, key } = event;
    this.fast = event.shiftKey;
    if (event.isComposing || !desk.playing) return;
    if (code === 'Escape') return desk.escape();
    if (target instanceof Element && target.matches('input:not([type=range]), textarea, select')) return;
    // a slider takes only the keys that move it
    if (target instanceof Element && target.matches('input') && /^(Arrow|Page|Home|End)/.test(code)) return;
    if (desk.popKey(event)) return event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      if (code !== 'KeyZ' || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (!event.repeat) desk.undo();
      return;
    }
    if (event.altKey) return;
    // the button that the Tab key chose takes these itself
    if ((code === 'Space' || key === 'Enter') && target instanceof Element && target.matches('button:focus-visible, a')) return;
    if (WAYS[code]) {
      event.preventDefault();
      this.held.add(code);
      return;
    }
    if (code === 'Space') {
      event.preventDefault();
      if (!event.repeat) [this.space, this.used] = [true, false];
      return;
    }
    if (!event.repeat && this.press(code, key)) event.preventDefault();
  }

  /** True when the key does something. */
  private press(code: string, key: string): boolean {
    const { desk } = this;
    const { parts } = desk;
    const { builder, editor } = parts;
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(code)?.[1];
    if (key === '?') desk.unlessAsked(() => desk.showKeys());
    else if (code === 'KeyE' || key === '+' || key === '=') desk.zoom(1);
    else if (code === 'KeyQ' || key === '-') desk.zoom(-1);
    else if (key === ',' || key === '.') desk.turn(key === ',');
    else if (code === 'KeyC') desk.setMode('center');
    else if (digit === '0') desk.wholePixels();
    else if (editor.open) return false;
    else if (digit && Number(digit) <= 4) parts.ui.choose((Speed.pause + Number(digit)) as Speed);
    else if (code === 'KeyU') builder.showUnderground(!builder.underground);
    else if (code === 'KeyV') builder.showUnderground(false);
    else if (code === 'KeyX') desk.pick(0);
    else if (code === 'KeyZ') desk.setMode('ask');
    else if (key === ']' || key === '[') desk.neighbor(key === ']' ? 1 : -1);
    else if (PAGES[code]) desk.unlessAsked(() => desk.togglePage(PAGES[code]!));
    else return false;
    return true;
  }
}
