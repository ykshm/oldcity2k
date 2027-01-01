// The small board that tells the name and the key of a button under the mouse.
import { element } from './dom';
import { putBeside } from './ui';

const LATER_MS = 350;
/** While one shows, the next one comes sooner. */
const SOON_MS = 60;
const GAP = 6;

/** A text, or the parts of a larger board. */
type Content = string | HTMLElement[];
interface Tip {
  content(): Content;
  key: string;
}

const known = new WeakMap<Element, Tip>();

/** Show this while the mouse is on a part. */
export function tip<Part extends HTMLElement>(part: Part, content: string | (() => Content), key = ''): Part {
  known.set(part, { content: typeof content === 'function' ? content : () => content, key });
  return part;
}

export class Tips {
  readonly box = element('div');
  private timer = 0;
  private owner: Element | null = null;
  private readonly stop = new AbortController();

  constructor(game: HTMLElement) {
    this.box.id = 'tip';
    this.box.hidden = true;
    game.append(this.box);
    const { signal } = this.stop;
    document.addEventListener('pointerover', (event) => event.pointerType !== 'touch' && this.over(event.target), { signal });
    document.addEventListener('pointerdown', () => this.hide(), { signal, capture: true });
    document.addEventListener('focusin', ({ target }) => target instanceof Element && target.matches(':focus-visible') && this.find(target) && this.show(target), { signal });
    document.addEventListener('focusout', () => this.hide(), { signal });
  }

  end(): void {
    this.hide();
    this.stop.abort();
    this.box.remove();
  }

  /** The part with a tip at or around `target`, or a button that has only a picture. */
  private find(target: EventTarget | null): Element | null {
    for (let part = target; part instanceof Element; part = part.parentElement) {
      if (known.has(part)) return part;
      if (part.matches('button[aria-label]') && !part.textContent!.trim()) return part;
    }
    return null;
  }

  private over(target: EventTarget | null): void {
    const part = this.find(target);
    if (part && part === this.owner) return;
    const wait = this.box.hidden ? LATER_MS : SOON_MS;
    this.hide();
    this.owner = part;
    if (part) this.timer = window.setTimeout(() => this.show(part), wait);
  }

  hide(): void {
    clearTimeout(this.timer);
    this.owner = null;
    this.box.hidden = true;
  }

  private show(part: Element): void {
    if (!part.isConnected) return;
    const { content, key } = known.get(part) ?? { content: () => part.getAttribute('aria-label')!, key: '' };
    const shown = content();
    const large = typeof shown !== 'string';
    if (!shown.length) return;
    this.owner = part;
    this.box.className = large ? 'large' : '';
    this.box.replaceChildren(...(large ? shown : [shown]), ...(key ? [element('kbd', '', key)] : []));
    this.box.hidden = false;
    const area = part.getBoundingClientRect();
    // beside what lies at the left edge, and below or above the rest
    if (large || (area.left < 180 && area.top > 40)) return putBeside(this.box, area, GAP);
    const below = area.bottom + GAP + this.box.offsetHeight < window.innerHeight;
    putBeside(this.box, new DOMRect(area.left, below ? area.bottom + GAP : area.top - GAP - this.box.offsetHeight, 0, 0), 0);
  }
}
