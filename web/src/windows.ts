// The windows over the map on the screen for a mouse (docs/web-port/pc.md). Each has a key, and
// any number of them can be open. They lie in `#windows`, which covers the map between the bars,
// and never leave it. The sheet of ui.ts stays for what the player does one at a time.
import { button, element, find, write } from './dom';
import { icon } from './icons';

/** Where the browser keeps the places and the sizes. */
const KEY = 'oldcity2k-windows';
const USUAL_WIDTH = 470;
/** Between the edge of the map and a window that finds its place by itself. */
const MARGIN = 12;
/** The places that such a window tries lie this far from each other. */
const STEP = 20;
/** And so far from the next window. */
const GAP = 8;
/** The most of the height of the map that a window takes when its contents decide. */
const MOST_HEIGHT = 0.84;
/** Without a free place it lies this far beside another one. */
const CASCADE = 32;
/** How far a window stays away from the tile that it tells about. */
const AROUND = 48;
/** The time between two updates. */
const REFRESH_MS = 250;

type Size = readonly [width: number, height: number];
/** A place in the map, and for a window that can change it the size. */
interface Spot {
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** The player put it there. Without this it makes room for the others. */
  own?: boolean;
}

export interface WindowOptions {
  /** Where the arrow at the title goes. */
  back?: (() => void) | undefined;
  foot?: HTMLElement | undefined;
  /** Beside the title. */
  aside?: HTMLElement | undefined;
  /** Windows of one kind share the place that the browser keeps. Without it, the key is the kind. */
  kind?: string;
  width?: number;
  /** With these two the player can change the size: the first one, and the least. */
  size?: Size;
  least?: Size;
  /** A point of the page that it should not cover. */
  avoid?: readonly [number, number] | undefined;
  /** Only the contents change: the window stays where it is, and behind the others. */
  quiet?: boolean;
  /** The city changed. Change the texts in their places: a new button loses the press on it. */
  refresh?: (() => void) | undefined;
  /** Called in each frame. */
  tick?: (() => void) | undefined;
  /** The window has another size. */
  resized?: (() => void) | undefined;
}

interface Made {
  key: string;
  kind: string;
  root: HTMLElement;
  title: HTMLElement;
  back: HTMLButtonElement;
  aside: HTMLElement;
  body: HTMLElement;
  foot: HTMLElement;
  spot: Spot;
  least: Size | undefined;
  options: WindowOptions;
  /** The last size on the screen. */
  seen: string;
}

const limit = (value: number, most: number): number => Math.max(0, Math.min(value, most));
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export class Windows {
  private readonly root = element('div');
  /** From the back to the front. */
  private order: Made[] = [];
  private readonly spots: Record<string, Spot> = {};
  private dirty = false;
  private refreshedAt = -Infinity;
  private dimmed = false;
  private readonly observer = new ResizeObserver(() => this.fit());

  /** `moved` runs when another window is in front, or none. `before` runs before one opens or closes. */
  constructor(
    private readonly before: () => void,
    private readonly moved: () => void,
  ) {
    this.root.id = 'windows';
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Partial<Spot> | null>;
      for (const [kind, spot] of Object.entries(kept)) {
        if (!spot || !finite(spot.x) || !finite(spot.y)) continue;
        this.spots[kind] = { x: spot.x, y: spot.y, own: spot.own === true, ...(finite(spot.width) && finite(spot.height) && { width: spot.width, height: spot.height }) };
      }
    } catch {
      // nothing is kept, or the browser does not allow it
    }
  }

  // ---- in and out, with the screen for a mouse ----

  begin(): void {
    find('#game').append(this.root);
    this.observer.observe(this.root);
  }

  end(): void {
    this.closeAll();
    this.observer.disconnect();
    this.root.remove();
  }

  // ---- what is open ----

  has(key: string): boolean {
    return this.order.some((made) => made.key === key);
  }

  /** The keys and the titles, the front one first. */
  get list(): { key: string; title: string }[] {
    return this.order.map(({ key, title }) => ({ key, title: title.textContent! })).reverse();
  }

  /** Open a window, or fill the one with this key again. */
  show(key: string, title: string, body: HTMLElement, options: WindowOptions = {}): void {
    if (!options.quiet) this.before();
    const known = this.order.find((made) => made.key === key);
    const made = known ?? this.make(key, options);
    made.options = options;
    write(made.title, title);
    made.root.setAttribute('aria-label', title);
    made.back.hidden = !options.back;
    made.foot.hidden = !options.foot;
    // a button that stays keeps the press on it
    for (const [part, next] of [[made.aside, options.aside], [made.foot, options.foot]] as const) {
      if (part.firstElementChild !== (next ?? null)) part.replaceChildren(...(next ? [next] : []));
    }
    const { scrollTop } = made.body;
    made.body.replaceChildren(body);
    made.body.scrollTop = options.quiet ? scrollTop : 0;
    if (!known) this.settle(made);
    if (!options.quiet) this.front(key);
  }

  front(key: string): void {
    const made = this.order.find((known) => known.key === key);
    if (!made) return;
    this.order = [...this.order.filter((known) => known !== made), made];
    this.stack();
  }

  close(key: string): void {
    const made = this.order.find((known) => known.key === key);
    if (!made) return;
    this.before();
    this.remove(made);
    this.stack();
  }

  /** True when there was one. */
  closeFront(): boolean {
    const made = this.order.at(-1);
    if (made) this.close(made.key);
    return made !== undefined;
  }

  closeAll(): void {
    if (this.order.length === 0) return;
    this.before();
    [...this.order].forEach((made) => this.remove(made));
    this.stack();
  }

  private remove(made: Made): void {
    this.observer.unobserve(made.root);
    made.root.remove();
    this.order = this.order.filter((known) => known !== made);
  }

  private stack(): void {
    this.order.forEach(({ root }, at) => {
      root.style.zIndex = String(at + 1);
      root.classList.toggle('front', at === this.order.length - 1);
    });
    this.moved();
  }

  /** A question of the city waits for its answer: the windows take no press. */
  dim(on: boolean): void {
    if (this.dimmed === on) return;
    this.dimmed = on;
    this.root.classList.toggle('dim', on);
    for (const { root } of this.order) for (const part of root.children) part.toggleAttribute('inert', on);
  }

  // ---- what changes ----

  /** The city changed: the windows follow soon. */
  changed(): void {
    this.dirty = true;
  }

  refresh(): void {
    this.dirty = false;
    for (const { options } of [...this.order]) options.refresh?.();
  }

  /** Runs in each frame. */
  tick(now: number): void {
    if (this.dirty && now - this.refreshedAt >= REFRESH_MS) {
      this.refreshedAt = now;
      this.refresh();
    }
    for (const { options } of this.order) options.tick?.();
  }

  /** What the other contents leave for a part of a window that the player can make larger. */
  room(key: string, part: Element): { width: number; height: number } | null {
    const made = this.order.find((known) => known.key === key);
    const content = made?.body.firstElementChild;
    if (!made || !made.least || !(content instanceof HTMLElement) || !content.contains(part)) return null;
    const { paddingTop, paddingBottom } = getComputedStyle(made.body);
    const others = content.getBoundingClientRect().height - part.getBoundingClientRect().height;
    return { width: content.clientWidth, height: Math.floor(made.body.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) - others) };
  }

  // ---- places and sizes ----

  private make(key: string, { kind = key, width = USUAL_WIDTH, size, least }: WindowOptions): Made {
    const root = element('section', 'window');
    root.dataset.window = key;
    root.setAttribute('role', 'dialog');
    const head = element('header');
    const [title, aside, body, foot] = [element('h2'), element('span', 'window-aside'), element('div', 'window-body'), element('footer')];
    body.dataset.scroll = '';
    const back = button('', icon('back', 20), '戻る', () => made.options.back?.());
    const close = button('window-close', icon('close', 20), '閉じる', () => this.close(key));
    head.append(back, title, aside, close);
    root.append(head, body, foot);
    const known = this.spots[kind];
    const spot: Spot = { x: 0, y: 0, ...(size && { width: known?.width ?? size[0], height: known?.height ?? size[1] }) };
    const made: Made = { key, kind, root, title, back, aside, body, foot, spot, least, options: {}, seen: '' };
    if (!size) root.style.width = `${width}px`;
    else {
      const grip = element('i', 'grip');
      root.append(grip);
      this.drag(made, grip, (from, x, y) => {
        const [most, tall] = [this.root.clientWidth - from.x, this.root.clientHeight - from.y];
        spot.width = Math.min(most, Math.max(from.width! + x, least?.[0] ?? 0));
        spot.height = Math.min(tall, Math.max(from.height! + y, least?.[1] ?? 0));
      });
    }
    this.drag(made, head, (from, x, y) => {
      spot.x = limit(from.x + x, this.root.clientWidth - root.offsetWidth);
      spot.y = limit(from.y + y, this.root.clientHeight - root.offsetHeight);
    });
    root.addEventListener('pointerdown', () => !root.classList.contains('front') && this.front(key), true);
    this.order.push(made);
    this.root.append(root);
    this.observer.observe(root);
    return made;
  }

  /** Pull a part of a window. `change` gets the spot of the start, and how far the pointer went. */
  private drag(made: Made, part: HTMLElement, change: (from: Spot, x: number, y: number) => void): void {
    let from: { id: number; x: number; y: number; spot: Spot } | null = null;
    part.addEventListener('pointerdown', (event) => {
      if (from || event.button !== 0 || (event.target as Element).closest('button')) return;
      const { offsetLeft: x, offsetTop: y, offsetWidth, offsetHeight } = made.root;
      // what it has on the screen: a smaller map can have moved it
      Object.assign(made.spot, { x, y }, made.spot.width !== undefined && { width: offsetWidth, height: offsetHeight });
      from = { id: event.pointerId, x: event.clientX, y: event.clientY, spot: { ...made.spot } };
      part.setPointerCapture(event.pointerId);
    });
    part.addEventListener('pointermove', (event) => {
      if (from?.id !== event.pointerId) return;
      change(from.spot, event.clientX - from.x, event.clientY - from.y);
      this.place(made);
    });
    for (const name of ['pointerup', 'pointercancel'] as const) {
      part.addEventListener(name, (event) => {
        if (from?.id !== event.pointerId) return;
        const { x, y, width, height } = from.spot;
        from = null;
        const { spot } = made;
        if (x !== spot.x || y !== spot.y || width !== spot.width || height !== spot.height) this.keep(made, true);
      });
    }
  }

  private keep({ kind, spot }: Made, own: boolean): void {
    this.spots[kind] = { ...spot, own };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.spots));
    } catch {
      // it holds until the page goes
    }
  }

  /** Give a new window its place: the one that the browser kept, or a free one. */
  private settle(made: Made): void {
    const { kind, root, spot, options } = made;
    this.place(made);
    const known = this.spots[kind];
    const others = this.order.filter((other) => other !== made);
    const same = others.filter((other) => other.kind === kind);
    if (known && (known.own ? this.free(known, root, same) : this.free(known, root, others, options.avoid))) Object.assign(spot, { x: known.x, y: known.y });
    else Object.assign(spot, this.search(root, others, options.avoid));
    this.place(made);
    if (!known) this.keep(made, false);
  }

  private free({ x, y }: Spot, { offsetWidth, offsetHeight }: HTMLElement, others: Made[], avoid?: readonly [number, number], gap = 0): boolean {
    const clear = (left: number, top: number, right: number, bottom: number): boolean => x >= right || x + offsetWidth <= left || y >= bottom || y + offsetHeight <= top;
    if (avoid) {
      const { left, top } = this.root.getBoundingClientRect();
      const [aimX, aimY] = [avoid[0] - left, avoid[1] - top];
      if (!clear(aimX - AROUND, aimY - AROUND, aimX + AROUND, aimY + AROUND)) return false;
    }
    return others.every(({ root }) => clear(root.offsetLeft - gap, root.offsetTop - gap, root.offsetLeft + root.offsetWidth + gap, root.offsetTop + root.offsetHeight + gap));
  }

  private search(root: HTMLElement, others: Made[], avoid?: readonly [number, number]): Spot {
    const [right, bottom] = [this.root.clientWidth - root.offsetWidth, this.root.clientHeight - root.offsetHeight];
    for (const away of avoid ? [avoid, undefined] : [undefined]) {
      for (let y = MARGIN; y <= bottom; y += STEP) for (let x = MARGIN; x <= right; x += STEP) if (this.free({ x, y }, root, others, away, GAP)) return { x, y };
    }
    // the title of every other one stays in sight
    const rows = Math.max(1, Math.floor((bottom - MARGIN) / CASCADE) + 1);
    for (let at = 0; at < others.length; at++) {
      const spot = { x: MARGIN + CASCADE * at, y: MARGIN + CASCADE * (at % rows) };
      if (others.every((other) => Math.abs(other.root.offsetLeft - spot.x) >= STEP || Math.abs(other.root.offsetTop - spot.y) >= STEP)) return spot;
    }
    return { x: MARGIN + CASCADE * others.length, y: MARGIN };
  }

  /** Put a window where it wants to be, as far as the map goes. */
  private place({ root, spot, least }: Made): void {
    const [most, tall] = [this.root.clientWidth, this.root.clientHeight];
    if (spot.width !== undefined && spot.height !== undefined) {
      root.style.width = `${Math.min(most, Math.max(spot.width, least?.[0] ?? 0))}px`;
      root.style.height = `${Math.min(tall, Math.max(spot.height, least?.[1] ?? 0))}px`;
    } else root.style.maxHeight = `${Math.floor(tall * MOST_HEIGHT)}px`;
    root.style.left = `${Math.round(limit(spot.x, most - root.offsetWidth))}px`;
    root.style.top = `${Math.round(limit(spot.y, tall - root.offsetHeight))}px`;
  }

  /** The texts have another size. */
  refit(): void {
    this.fit();
    for (const { options } of this.order) options.resized?.();
  }

  /** The map or a window has another size. */
  private fit(): void {
    for (const made of this.order) {
      this.place(made);
      const seen = `${made.root.offsetWidth} ${made.root.offsetHeight}`;
      if (made.seen !== '' && made.seen !== seen) made.options.resized?.();
      made.seen = seen;
    }
  }
}
