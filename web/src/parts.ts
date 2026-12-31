// Parts that several pages of the info sheet use.
import { button, element, money } from './dom';
import { CANCEL } from './info-texts';

/** How much of the next button shows beside the chosen one. */
const NEXT_CHIP = 36;

/** Income with a plus, spending with a minus. */
export const signed = (value: number): string => (value > 0 ? `+${money(value)}` : money(value));

/** An amount, red when it is less than nothing. */
export function writeMoney(target: HTMLElement, value: number, text = money(value)): void {
  if (target.textContent !== text) target.textContent = text;
  target.classList.toggle('minus', value < 0);
}

/** A few numbers side by side. It gives their outputs. */
export function sums(labels: string[]): { body: HTMLElement; labels: HTMLElement[]; values: HTMLElement[] } {
  const body = element('div', 'sums');
  const cells = labels.map((label) => {
    const cell = element('div');
    const [name, value] = [element('small', '', label), element('b')];
    cell.append(name, value);
    body.append(cell);
    return [name, value] as const;
  });
  return { body, labels: cells.map(([name]) => name), values: cells.map(([, value]) => value) };
}

/** A table whose first column names the rows. The rows after `ahead` are not reached yet, and `aheadText` stands before them. */
export function table(heads: string[], rows: string[][], ahead = rows.length, aheadText = ''): HTMLTableElement {
  const made = element('table', 'numbers');
  const line = (cells: string[], tag: 'th' | 'td'): HTMLElement => {
    const row = element('tr');
    row.append(...cells.map((text, at) => element(at ? tag : 'th', '', text)));
    return row;
  };
  const [head, body] = [element('thead'), element('tbody')];
  head.append(line(heads, 'th'));
  rows.forEach((cells, at) => {
    if (at === ahead) {
      const row = element('tr', 'ahead-head');
      row.append(Object.assign(element('th', '', aheadText), { colSpan: heads.length }));
      body.append(row);
    }
    const row = line(cells, 'td');
    row.classList.toggle('ahead', at >= ahead);
    body.append(row);
  });
  made.append(head, body);
  return made;
}

/** One choice of many: groups of buttons side by side, which a finger can move. The names must differ. */
export function chips<Value extends string | number>(label: string, groups: (readonly (readonly [Value, string])[])[], chosen: Value, pick: (value: Value) => void): HTMLElement {
  const row = element('div', 'chips');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', label);
  const all = new Map<Value, HTMLElement>();
  const choose = (value: Value): void => {
    all.forEach((part, own) => part.setAttribute('aria-checked', String(own === value)));
    // the whole button, and a part of the next one
    const [part, box] = [all.get(value)!.getBoundingClientRect(), row.getBoundingClientRect()];
    const over = Math.max(0, part.right + NEXT_CHIP - box.right) || Math.min(0, part.left - NEXT_CHIP - box.left);
    if (over) row.scrollBy({ left: over, behavior: 'smooth' });
  };
  for (const group of groups) {
    const box = element('div', 'segments');
    for (const [value, name] of group) {
      const part = button('', `<b>${name}</b>`, '', () => {
        choose(value);
        pick(value);
      });
      part.setAttribute('role', 'radio');
      part.dataset.value = String(value);
      all.set(value, part);
      box.append(part);
    }
    row.append(box);
  }
  choose(chosen);
  // it is in the page a moment later
  requestAnimationFrame(() => row.isConnected && choose(chosen));
  return row;
}

/** The second step of something that cannot be taken back: what it does, and the button that does it. */
export function sureCard(question: string, answer: string, run: () => void, cancel: () => void): HTMLElement {
  const card = element('div', 'sure');
  const row = element('div', 'pair');
  row.append(button('ghost', CANCEL, '', cancel), button('primary', answer, '', run));
  card.append(element('p', '', question), row);
  return card;
}
