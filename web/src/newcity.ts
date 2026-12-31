// The screen of a new city: a picture of the terrain on top, the settings below it.
import { button, element, find, write } from './dom';
import { DEFAULT_TERRAIN, Difficulty, LARGEST_SLIDER, STARTING_YEARS, type Engine, type Founding, type TerrainOptions } from './engine';
import { icon } from './icons';
import { DIFFICULTIES, DIFFICULTY_NOTES, FOUND, LONGEST_NAME, NEW_NAME } from './texts';

/** The part of the picture that shows: the highest mountains reach its top, and below it there is only background. */
const [TOP, HEIGHT] = [44, 612];
/** The buttons beside a slider change it by this much. */
const STEP = 5;
const SEEDS = 2 ** 32;

export interface NewCityActions {
  begin(founding: Omit<Founding, 'mayor'>): void;
  leave(): void;
  /** Open the terrain editor. */
  edit(): void;
  /** The player asked for another terrain. */
  again(): void;
  failed(error: unknown): void;
}

export class NewCity {
  private readonly root = find('#founding');
  private readonly canvas = element('canvas');
  private readonly name = element('input');
  private readonly body = element('div');
  private readonly note = element('p', 'edited-note', FOUND.edited);
  private options: TerrainOptions = { ...DEFAULT_TERRAIN };
  private difficulty: Difficulty = Difficulty.easy;
  private year: Founding['year'] = STARTING_YEARS[0];
  private seed = 0;
  private waiting = 0;

  constructor(
    private readonly engine: Engine,
    private readonly actions: NewCityActions,
  ) {
    const head = element('header', '', `<h2>${FOUND.title}</h2>`);
    head.append(button('ghost', FOUND.leave, '', () => actions.leave()));
    const picture = element('div', 'terrain');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', FOUND.picture);
    picture.append(
      this.canvas,
      button('ghost', FOUND.edit, '', () => {
        // the last change of a slider may not have its terrain yet
        if (this.waiting) this.draw();
        actions.edit();
      }),
    );
    this.body.id = 'founding-body';
    this.body.dataset.scroll = '';
    const foot = element('footer');
    foot.append(
      button('ghost', FOUND.again, '', () => (actions.again(), this.again())),
      button('primary', FOUND.begin, '', () => this.begin()),
    );
    this.root.append(head, picture, this.note, this.body, foot);
    prepareInput(this.name, FOUND.name, NEW_NAME);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(): void {
    this.options = { ...DEFAULT_TERRAIN };
    this.difficulty = Difficulty.easy;
    this.year = STARTING_YEARS[0];
    this.name.value = '';
    this.fill();
    this.root.hidden = false;
    this.body.scrollTop = 0;
    this.again();
  }

  /** The terrain has edits of the player. */
  get edited(): boolean {
    return !this.note.hidden;
  }

  /** Back from the terrain editor, with the settings as they were. */
  resume(edited: boolean): void {
    this.paint(edited);
    this.root.hidden = false;
  }

  hide(): void {
    clearTimeout(this.waiting);
    this.waiting = 0;
    this.name.blur();
    this.root.hidden = true;
  }

  private again(): void {
    this.seed = Math.floor(Math.random() * SEEDS);
    this.draw();
  }

  begin(): void {
    // the last change of a slider may not have its terrain yet
    if (this.waiting) this.draw();
    this.actions.begin({ name: this.name.value, difficulty: this.difficulty, year: this.year });
  }

  private changed(options: Partial<TerrainOptions>): void {
    Object.assign(this.options, options);
    // one picture for all changes until the browser has time
    this.waiting ||= window.setTimeout(() => this.draw(), 30);
  }

  private draw(): void {
    clearTimeout(this.waiting);
    this.waiting = 0;
    try {
      this.engine.makeTerrain(this.options, this.seed);
      this.paint(false);
    } catch (error) {
      this.actions.failed(error);
    }
  }

  /** The picture of the terrain that the engine has. */
  private paint(edited: boolean): void {
    this.note.hidden = !edited;
    const image = this.engine.terrainPicture(0);
    if (this.canvas.width !== image.width) [this.canvas.width, this.canvas.height] = [image.width, HEIGHT];
    this.canvas.getContext('2d', { alpha: false })!.putImageData(image, 0, -TOP);
  }

  private fill(): void {
    const field = (label: string, ...parts: HTMLElement[]): HTMLElement => {
      const row = element('div', 'field', `<h3>${label}</h3>`);
      row.append(...parts);
      return row;
    };
    const note = element('p', 'note', DIFFICULTY_NOTES[this.difficulty]);
    this.body.replaceChildren(
      field(FOUND.name, this.name),
      field(
        FOUND.terrain,
        this.toggles(),
        ...(['hills', 'water', 'trees'] as const).map((key) => this.slider(key)),
      ),
      field(
        FOUND.difficulty,
        segments(FOUND.difficulty, DIFFICULTIES.map(([value, name, funds]) => [value, `<b>${name}</b><small>${funds}</small>`]), this.difficulty, (value) => {
          this.difficulty = value;
          write(note, DIFFICULTY_NOTES[value]);
        }),
        note,
      ),
      field(
        FOUND.year,
        segments(FOUND.year, STARTING_YEARS.map((year) => [year, `<b>${year}年</b>`]), this.year, (value) => (this.year = value)),
      ),
    );
  }

  private toggles(): HTMLElement {
    const row = element('div', 'toggles');
    for (const key of ['ocean', 'river'] as const) row.append(switchRow(FOUND[key], '', this.options[key], (on) => this.changed({ [key]: on })));
    return row;
  }

  private slider(key: 'hills' | 'water' | 'trees'): HTMLElement {
    return sliderRow(FOUND[key], { least: 0, most: LARGEST_SLIDER, step: STEP, value: this.options[key] }, (value) => this.changed({ [key]: value }));
  }
}

/** A number with a slider and two buttons, which change it by `step`. */
export function sliderRow(name: string, { least, most, step: size, value }: { least: number; most: number; step: number; value: number }, changed: (value: number) => void): HTMLElement {
  const row = element('div', 'slider', `<span>${name}</span>`);
  const input = element('input');
  const shown = element('output');
  Object.assign(input, { type: 'range', min: String(least), max: String(most), step: '1', value: String(value) });
  input.setAttribute('aria-label', name);
  const show = (): void => {
    input.style.setProperty('--p', String((Number(input.value) - least) / (most - least)));
    write(shown, input.value);
  };
  const take = (): void => {
    show();
    changed(Number(input.value));
  };
  const step = (by: number): void => {
    input.value = String(Number(input.value) + by);
    take();
  };
  input.addEventListener('input', take);
  show();
  row.append(button('', icon('minus', 20), `${name}${FOUND.less}`, () => step(-size)), input, button('', icon('plus', 20), `${name}${FOUND.more}`, () => step(size)), shown);
  return row;
}

/** A field for the name of a city. The page moves up for the keyboard, and Safari may leave it there. */
export function prepareInput(input: HTMLInputElement, label: string, placeholder: string): void {
  Object.assign(input, { type: 'text', placeholder, autocomplete: 'off', enterKeyHint: 'done', maxLength: LONGEST_NAME * 2 });
  input.className = 'name-input';
  input.setAttribute('aria-label', label);
  input.addEventListener('keydown', (event) => event.key === 'Enter' && !event.isComposing && input.blur());
  input.addEventListener('blur', () => window.scrollTo(0, 0));
}

/** A row of values of which one is chosen. */
export function segments<Value extends string | number>(label: string, values: (readonly [Value, string])[], chosen: Value, pick: (value: Value) => void): HTMLElement {
  const row = element('div', 'segments');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', label);
  const choose = (value: Value): void => values.forEach(([own], at) => row.children[at]!.setAttribute('aria-checked', String(own === value)));
  for (const [value, html] of values) {
    const part = button('', html, '', () => {
      choose(value);
      pick(value);
    });
    part.setAttribute('role', 'radio');
    row.append(part);
  }
  choose(chosen);
  return row;
}

export function switchRow(name: string, note: string, on: boolean, turn: (on: boolean) => void): HTMLButtonElement {
  const row = button('switch-row', `<span><b>${name}</b>${note ? `<small>${note}</small>` : ''}</span><i></i>`, name, () => {
    const next = row.getAttribute('aria-checked') !== 'true';
    row.setAttribute('aria-checked', String(next));
    turn(next);
  });
  row.setAttribute('role', 'switch');
  row.setAttribute('aria-checked', String(on));
  return row;
}
