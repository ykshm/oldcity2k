// The sheets in which the player writes: a sign, the name of a facility, and the team
// of a stadium. They lie at the top, above the keyboard.
import { button, element, write } from './dom';
import { MOST_LETTERS, type Stadium } from './engine';
import { prepareInput } from './newcity';
import { NAMES } from './texts';
import { SPORTS } from './words';

export const NAMES_KEY = 'names';
/** The click of a finger comes sooner. */
const CLICK_MS = 500;

/** What a sheet shows. `foot` stays in view above the keyboard. */
export interface Form {
  title: string;
  body: HTMLElement;
  foot: HTMLElement;
  /** Runs when the sheet shows. */
  begin(): void;
}

const letters = (text: string): string[] => [...text];

/** A field for a text, and how many characters are left. */
function field(label: string, value: string, changed: () => void): { input: HTMLInputElement; left: HTMLElement; set: (text: string) => void } {
  const input = element('input');
  prepareInput(input, label, '');
  // the browser counts parts of characters, and would cut a word that the keyboard still changes
  input.removeAttribute('maxlength');
  const left = element('small', 'letters-left');
  const count = (): void => {
    const rest = MOST_LETTERS - letters(input.value).length;
    write(left, rest < 0 ? NAMES.over(-rest) : NAMES.left(rest));
    left.classList.toggle('bad', rest < 0);
    changed();
  };
  const cut = (): void => {
    if (letters(input.value).length > MOST_LETTERS) input.value = letters(input.value).slice(0, MOST_LETTERS).join('');
    count();
  };
  input.addEventListener('input', (event) => ((event as InputEvent).isComposing ? count() : cut()));
  input.addEventListener('compositionend', cut);
  const set = (text: string): void => {
    input.value = text;
    cut();
  };
  input.value = value;
  return { input, left, set };
}

/** Open the keyboard. The strip above the tools runs when the finger leaves it, and the
 * browser then still gives the focus to what lies there: take it back at its click. */
function takeFocus(input: HTMLInputElement): void {
  const again = (): void => {
    if (input.isConnected) input.focus();
  };
  input.focus();
  document.addEventListener('click', again, { once: true });
  setTimeout(() => document.removeEventListener('click', again), CLICK_MS);
}

/** A form: Enter on the keyboard does the same as the button. */
function form(parts: HTMLElement[], buttons: { save: string; cancel: string }, save: () => void, cancel: () => void): { body: HTMLElement; foot: HTMLElement; done: HTMLButtonElement } {
  const body = element('form', 'stack');
  const done = button('primary', buttons.save, '', save);
  const foot = element('div', 'pair');
  foot.append(button('ghost', buttons.cancel, '', cancel), done);
  body.append(...parts);
  body.addEventListener('submit', (event) => event.preventDefault());
  // the field gives the keyboard away at Enter, so the browser submits nothing.
  // 229 is an Enter that only ends a word of the Japanese keyboard, in Safari
  body.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (!done.disabled) save();
  });
  return { body, foot, done };
}

export interface TextOptions {
  title: string;
  label: string;
  value: string;
  note?: string;
  /** An empty text means something too. */
  empty?: boolean;
  save(text: string): void;
  cancel(): void;
  remove?: { label: string; run: () => void };
}

export function textForm({ title, label, value, note, empty = false, save, cancel, remove }: TextOptions): Form {
  const { input, left, set } = field(label, value, () => (made.done.disabled = !empty && input.value.trim() === ''));
  const made = form([input, left, ...(note ? [element('p', 'note', note)] : [])], NAMES, () => save(letters(input.value).slice(0, MOST_LETTERS).join('')), cancel);
  if (remove) made.body.append(button('ghost danger', remove.label, '', remove.run));
  set(value);
  return { title, ...made, begin: () => takeFocus(input) };
}

/** The game and the team of a stadium. */
export function teamForm({ teams }: Stadium, save: (team: number, name: string) => void, cancel: () => void): Form {
  let chosen = -1;
  /** The name that the player gave this game before, which the field got by itself. */
  let filled = '';
  const ready = (): void => void (made.done.disabled = chosen < 0 || input.value.trim() === '');
  const { input, left, set } = field(NAMES.team, '', () => ready());
  const grid = element('div', 'menu-grid');
  grid.setAttribute('role', 'radiogroup');
  grid.setAttribute('aria-label', NAMES.sport);
  const games = teams.map(({ free, name }, team) => {
    const game = button('ghost', `<span>${SPORTS[team]!}${free ? '' : `<small>${NAMES.taken}</small>`}</span>`, '', () => {
      chosen = team;
      games.forEach((other, at) => {
        other.setAttribute('aria-checked', String(at === team));
        other.classList.toggle('on', at === team);
      });
      if (input.value === filled) set((filled = name));
      ready();
    });
    game.setAttribute('role', 'radio');
    game.setAttribute('aria-checked', 'false');
    game.disabled = !free;
    return game;
  });
  grid.append(...games);
  const made = form(
    [element('h3', '', NAMES.sport), grid, element('h3', '', NAMES.team), input, left],
    { save: NAMES.save, cancel: NAMES.later },
    () => save(chosen, letters(input.value).slice(0, MOST_LETTERS).join('')),
    cancel,
  );
  set('');
  return { title: NAMES.stadium, ...made, begin: () => undefined };
}
