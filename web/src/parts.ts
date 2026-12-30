// Parts that several pages of the info sheet use.
import { button, element, money } from './dom';
import { CANCEL } from './info-texts';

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

/** The second step of something that cannot be taken back: what it does, and the button that does it. */
export function sureCard(question: string, answer: string, run: () => void, cancel: () => void): HTMLElement {
  const card = element('div', 'sure');
  const row = element('div', 'pair');
  row.append(button('ghost', CANCEL, '', cancel), button('primary', answer, '', run));
  card.append(element('p', '', question), row);
  return card;
}
