// Small helpers for the parts around the map.

export const find = <T extends HTMLElement = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, name = '', html = ''): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = name;
  made.innerHTML = html;
  return made;
}

export function button(name: string, html: string, label: string, run: (event: MouseEvent) => void): HTMLButtonElement {
  const made = element('button', name, html);
  made.type = 'button';
  if (label) made.setAttribute('aria-label', label);
  made.addEventListener('click', run);
  return made;
}

/** A button that runs when the finger leaves it, not at the click: after a longer
 * press the browser sometimes sends no click (docs/web-port/design/README.md, 9). */
export function firmButton(name: string, html: string, run: () => void): HTMLButtonElement {
  const made = element('button', name, html);
  made.type = 'button';
  // a click without a pointer comes from the keyboard
  made.addEventListener('click', (event) => event.detail === 0 && run());
  let pointer: number | null = null;
  made.addEventListener('pointerdown', (event) => {
    pointer = event.pointerId;
    made.setPointerCapture(pointer);
  });
  made.addEventListener('pointercancel', () => (pointer = null));
  made.addEventListener('pointerup', (event) => {
    const own = pointer === event.pointerId && !made.disabled;
    pointer = null;
    const { left, right, top, bottom } = made.getBoundingClientRect();
    if (own && event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) run();
  });
  return made;
}

/** Change the text only if it differs: this runs in each frame. */
export function write(target: HTMLElement, text: string): void {
  if (target.textContent !== text) target.textContent = text;
}

export const money = (value: number): string => `${value < 0 ? '-' : ''}$${Math.abs(value).toLocaleString('en-US')}`;
