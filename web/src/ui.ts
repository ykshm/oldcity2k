// The parts around the map: layout 1 of docs/web-port/design (status bar on
// top, tool groups below).
import { CATEGORIES } from './catalog';
import { button, element, find, money, write } from './dom';
import { Speed, type Status, type Tool } from './engine';
import { hold, renew } from './guard';
import type { Covered } from './camera';
import type { Area } from './handles';
import type { HelpBoard } from './help';
import { icon } from './icons';
import { change, setting } from './settings';
import { ANSWER_FIRST, BUDGET } from './info-texts';
import { MENU, TURN } from './texts';

export interface Actions {
  setSpeed(speed: Speed): void;
  zoom(direction: 1 | -1): void;
  resetMeter(): void;
  /** Called when the bars change their size. */
  measured(covered: Covered): void;
  /** Called when that or something else over the map changes: what is free, and what lies in it. */
  covered(free: Area, blocks: Area[]): void;
  /** The cards of a category of tools. */
  cards(category: number): HTMLElement;
  showUnderground(underground: boolean): void;
  info(): void;
  budget(): void;
  /** The sheet with this key went away. */
  sheetClosed(key: string): void;
  menu(): void;
  /** Turn the map a quarter turn. */
  turn(counterClockwise: boolean): void;
}

export interface SheetOptions {
  /** Where the button at the title goes back to. */
  back?: () => void;
  /** It may cover most of the map. */
  roomy?: boolean;
  /** It always does: a text field at its top stays above the keyboard. */
  full?: boolean;
  /** A button beside the title. */
  aside?: HTMLElement | undefined;
  /** Buttons that stay below the part that scrolls. */
  foot?: HTMLElement | undefined;
  /** The map stays in use above it: its middle moves there, and a finger that moves the map does not close the sheet. */
  beside?: boolean;
  /** It has a text field: it lies at the top, above the keyboard. */
  typing?: boolean;
  /** Only its own buttons close it: it asks something. */
  fixed?: boolean;
}

const SPEEDS: [Speed, string][] = [
  [Speed.pause, '停止'],
  [Speed.turtle, 'ゆっくり'],
  [Speed.llama, 'ふつう'],
  [Speed.cheetah, '速い'],
  [Speed.swallow, '最速'],
];
/** The name of the last tab, and the key of its sheet. */
export const INFO = '情報';
/** The keys of the sheets that stay beside the work: this, a query, and the list of the keys. */
const PAGES: readonly string[] = [INFO, 'query', 'keys'];
/** The demand that fills a bar, as in the desktop version. */
export const MOST_DEMAND = 2000;
const TOAST_MS = 2600;
/** Between a press and what opens beside it. */
const [BOARD_GAP, SHEET_GAP] = [14, 28];
/** How far down a sheet must go to close. */
const CLOSE_DISTANCE = 70;

export const bars = (level: number): string =>
  `<span class="bars" aria-hidden="true">${SPEEDS.slice(1)
    .map((_, at) => `<i class="${at < level ? 'on' : ''}"></i>`)
    .join('')}</span>`;

/** Put a part of the page beside an area, and keep it in the window. */
export function putBeside(part: HTMLElement, { left, right, top }: DOMRect, gap: number): void {
  const [width, height] = [part.offsetWidth, part.offsetHeight];
  const x = right + gap + width > window.innerWidth - 4 ? left - gap - width : right + gap;
  part.style.left = `${Math.round(Math.max(4, Math.min(x, window.innerWidth - width - 4)))}px`;
  part.style.top = `${Math.round(Math.max(4, Math.min(top, window.innerHeight - height - 4)))}px`;
}

export class Interface {
  meterShown = setting('meter');
  private speed: Speed = Speed.pause;
  private running: Speed = Speed.llama;
  private toastTimer = 0;
  private readonly toggle: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly choices = find('#speeds');
  private readonly tabs = new Map<string, HTMLButtonElement>();
  private readonly sheet = find('#sheet');
  private readonly layers: HTMLButtonElement;
  /** What the sheet shows, or nothing when it is closed. */
  private open = '';
  /** Where the last press was. */
  private pressed: [number, number] = [0, 0];
  private back: (() => void) | undefined;
  private fixed = false;
  private besideMap = false;
  private typed = false;
  private readonly backButton: HTMLButtonElement;
  measure = (): void => {};
  /** What the bars of the screen for a mouse cover, while it shows. */
  desk: (() => Required<Covered>) | null = null;

  constructor(private readonly actions: Actions) {
    this.toggle = button('speed-toggle', '', '止める', () => this.togglePause());
    this.more = button('speed-more', '', '速さを選ぶ', () => this.showSpeeds(Boolean(this.choices.hidden)));
    find('#speed').append(this.toggle, this.more);
    find('#zoom').append(
      button('', icon('plus', 22), '拡大', () => actions.zoom(1)),
      button('', icon('minus', 22), '縮小', () => actions.zoom(-1)),
    );

    this.layers = button('', '<span>地上</span><span>地下</span>', '', () => actions.showUnderground(this.layers.getAttribute('aria-checked') !== 'true'));
    this.layers.setAttribute('role', 'switch');
    this.layers.setAttribute('aria-label', '地下を表示する');
    find('#layers').append(this.layers);
    this.showLayer(false);
    const menu = button('', icon('menu', 22), MENU.title, () => (this.showSpeeds(false), actions.menu()));
    find('#menu').append(menu);
    const turn = (counterClockwise: boolean): void => {
      this.showSpeeds(false);
      if (this.fixed) this.toast(ANSWER_FIRST);
      else actions.turn(counterClockwise);
    };
    find('#turn').append(
      button('', icon('turnLeft', 24), TURN.left, () => turn(true)),
      button('', icon('turnRight', 24), TURN.right, () => turn(false)),
    );

    for (const [name, picture, show] of [
      ...CATEGORIES.map(({ name, icon }, at) => [name, icon, () => this.openSheet(name, name, actions.cards(at))] as const),
      [INFO, 'info', () => actions.info()] as const,
    ]) {
      const tab = button('tab', `${icon(picture, 26)}<span>${name}</span>`, '', () => {
        this.showSpeeds(false);
        if (this.fixed) this.toast(ANSWER_FIRST);
        else if (this.open === name) this.closeSheet();
        else show();
      });
      this.tabs.set(name, tab);
      find('#tools').append(tab);
    }

    find('#sheet-close').innerHTML = icon('close');
    find('#sheet-close').addEventListener('click', () => this.closeSheet());
    this.backButton = button('', icon('back'), '戻る', () => this.back?.());
    this.backButton.id = 'sheet-back';
    find('#funds').addEventListener('click', () => {
      this.showSpeeds(false);
      if (this.fixed) this.toast(ANSWER_FIRST);
      else actions.budget();
    });
    find('#sheet-head').prepend(this.backButton);
    find('#meter').hidden = !this.meterShown;
    find('#meter-close').innerHTML = icon('close', 20);
    find('#meter-close').addEventListener('click', () => this.showMeter(false));
    find('#meter-reset').addEventListener('click', () => actions.resetMeter());
    find('#meter-copy').addEventListener('click', () => void this.copyMeter());
    this.dragSheet();
    for (const press of ['pointerdown', 'pointerup'] as const) document.addEventListener(press, ({ clientX, clientY }) => (this.pressed = [clientX, clientY]), true);
    find('#board-close').innerHTML = icon('close', 22);
    for (const name of ['#board-close', '#shade']) find(name).addEventListener('click', () => this.closeBoard());
    const text = find('#board-text');
    // the last line fades while more lines follow
    const fade = (): void => void text.classList.toggle('more', text.scrollTop + text.clientHeight < text.scrollHeight - 4);
    text.addEventListener('scroll', fade);
    new ResizeObserver(fade).observe(text);

    let sizes = '';
    this.measure = (): void => {
      const box = (name: string): DOMRect => find(name).getBoundingClientRect();
      // the dock lies above the strip of a disaster
      const alert = box('#alert');
      find('#game').style.setProperty('--alert', `${alert.height ? alert.height + 8 : 0}px`);
      const [whole, bar, tools, dock] = [box('#game'), box('#bar'), box('#tools'), box('#dock')];
      const covered: Covered = this.desk?.() ?? { top: bar.bottom - whole.top, bottom: whole.bottom - tools.top + (this.beside ? this.sheet.offsetHeight : 0) };
      const now = [whole.width, whole.height, ...Object.values(covered), devicePixelRatio].join();
      // the dock must not move the map
      if (sizes !== now) actions.measured(covered);
      sizes = now;
      const low = this.desk ? whole.bottom - covered.bottom : dock.height ? dock.top : alert.height ? alert.top : tools.top;
      const height = `${whole.bottom - low}px`;
      // the message moves with the strips
      if (find('#game').style.getPropertyValue('--low') !== height) hold(find('#toast'));
      find('#game').style.setProperty('--low', height);
      const blocks = ['#zoom', '#layers', '#land-undo', '#views', '#menu', '#turn', '#meter'].map(box).filter((area) => area.height > 0);
      actions.covered({ left: 0, top: covered.top, right: whole.width, bottom: low - whole.top }, blocks.map(({ left, top, right, bottom }) => ({ left: left - whole.left, top: top - whole.top, right: right - whole.left, bottom: bottom - whole.top })));
    };
    const observer = new ResizeObserver(() => this.measure());
    for (const name of ['#game', '#bar', '#tools', '#dock', '#alert', '#meter']) observer.observe(find(name));
    this.measure();
    this.followKeyboard();
  }

  /** The key of the open sheet, or nothing. */
  get sheetOpen(): string {
    return this.open;
  }

  /** The open sheet leaves the map in use. */
  get beside(): boolean {
    return this.open !== '' && this.besideMap && !this.desk;
  }

  /** The open sheet waits for an answer. */
  get asks(): boolean {
    return this.open !== '' && this.fixed;
  }

  /** The open sheet is a page to read beside the work, and no step of it. */
  get isPage(): boolean {
    return PAGES.includes(this.open);
  }

  /** Another tool is chosen: a step of the work before is over, and a page stays. */
  closeTask(): void {
    if (!this.fixed && !this.isPage) this.closeSheet();
  }

  /** The open sheet has a text field. */
  get typing(): boolean {
    return this.open !== '' && this.typed;
  }

  /** The keyboard covers a part of the page without a change of its size: tell the
   * sheets with a text field what is left (the style of `.typing`). */
  private followKeyboard(): void {
    const seen = window.visualViewport;
    if (!seen) return;
    const follow = (): void => {
      const { style } = find('#game');
      style.setProperty('--seen-top', `${Math.max(0, seen.offsetTop - find('#game').getBoundingClientRect().top)}px`);
      style.setProperty('--seen', `${seen.height}px`);
      const { activeElement } = document;
      if (this.typing && activeElement instanceof HTMLInputElement) activeElement.scrollIntoView({ block: 'nearest' });
    };
    seen.addEventListener('resize', follow);
    seen.addEventListener('scroll', follow);
    follow();
  }

  /** A finger went to the map: fold what covers it. True when something was open. */
  fold(): boolean {
    if (this.desk) return false;
    const open = (this.open !== '' && !this.fixed) || !this.choices.hidden;
    this.showSpeeds(false);
    if (!this.fixed) this.closeSheet();
    return open;
  }

  /** Mark the category of the chosen tool. */
  showTool(tool: Tool | null): void {
    CATEGORIES.forEach(({ name, groups }) => {
      const own = tool !== null && groups.some(({ tools }) => tools.some((card) => card.tool === tool.tool));
      this.tabs.get(name)!.classList.toggle('on', own);
    });
  }

  showLayer(underground: boolean): void {
    this.layers.setAttribute('aria-checked', String(underground));
  }

  update(status: Status): void {
    const funds = money(status.funds);
    if (find('#funds').textContent !== funds) find('#funds').setAttribute('aria-label', `${BUDGET.ofFunds} ${funds}`);
    write(find('#funds'), funds);
    find('#funds').classList.toggle('long', funds.length > 9);
    write(find('#date'), `${status.year}年${status.month}月`);
    write(find('#population'), `人口 ${status.population.toLocaleString('en-US')}`);

    const demands = [status.demandHomes, status.demandCommerce, status.demandIndustry];
    [...find('#demand').children].forEach((bar, at) => {
      const part = Math.max(-1, Math.min(1, demands[at]! / MOST_DEMAND));
      const value = Math.abs(part).toFixed(2);
      if ((bar as HTMLElement).dataset.value === String(part)) return;
      (bar as HTMLElement).dataset.value = String(part);
      (bar as HTMLElement).style.setProperty('--v', value);
      bar.classList.toggle('neg', part < 0);
    });

    if (this.speed !== status.speed || !this.toggle.innerHTML) this.showSpeed(status.speed as Speed);
  }

  get toastShown(): boolean {
    return find('#toast').classList.contains('on');
  }

  /** A short message, with a button if there is something to do. An empty one takes the old one away. */
  toast(text: string, time = TOAST_MS, action?: { label: string; run: () => void }): void {
    const toast = find('#toast');
    if (text) toast.textContent = text;
    if (action) hold(toast);
    if (action) toast.append(button('', action.label, '', () => (this.toast(''), action.run())));
    toast.classList.toggle('on', text !== '');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.remove('on'), time);
  }

  showNumbers(rows: [string, string][]): void {
    const list = find('#meter-rows');

    if (list.children.length !== rows.length * 2) {
      list.replaceChildren(...rows.flatMap(([name]) => [element('dt', '', name), element('dd', '')]));
    }
    rows.forEach(([name, value], at) => {
      write(list.children[at * 2] as HTMLElement, name);
      write(list.children[at * 2 + 1] as HTMLElement, value);
    });
  }

  /** Stop the time, or go on with the last speed. */
  togglePause(): void {
    this.choose(this.speed === Speed.pause ? this.running : Speed.pause);
  }

  choose(speed: Speed): void {
    this.showSpeeds(false);
    this.actions.setSpeed(speed);
  }

  private showSpeed(speed: Speed): void {
    this.speed = speed;
    if (speed !== Speed.pause) this.running = speed;
    const paused = speed === Speed.pause;
    const name = SPEEDS.find(([value]) => value === speed)?.[1] ?? '';
    this.toggle.innerHTML = icon(paused ? 'play' : 'pause', 20);
    this.toggle.setAttribute('aria-label', paused ? '進める' : '止める');
    this.more.innerHTML = `${bars(speed - Speed.pause)}<span>${paused ? '停止中' : name}</span>`;
    this.choices.replaceChildren(
      ...SPEEDS.map(([value, label]) => {
        const picture = value === Speed.pause ? icon('pause', 18) : bars(value - Speed.pause);
        const choice = button(`speed-item${value === speed ? ' on' : ''}`, `${picture}<span>${label}</span>`, '', () => this.choose(value));
        choice.setAttribute('aria-pressed', String(value === speed));
        return choice;
      }),
    );
  }

  private showSpeeds(shown: boolean): void {
    this.choices.hidden = !shown;
    this.more.setAttribute('aria-expanded', String(shown));
    if (shown && !this.fixed && !this.beside) this.closeSheet();
  }

  openSheet(key: string, title: string, body: HTMLElement, { back, roomy = false, full = false, aside, foot, fixed = false, beside = false, typing = false }: SheetOptions = {}): void {
    renew();
    this.closeBoard();
    this.toast('');
    this.fixed = fixed;
    find('#sheet-close').hidden = fixed;
    this.sheet.classList.toggle('fixed', fixed);
    find('#sheet-foot').hidden = !foot;
    if (foot) find('#sheet-foot').replaceChildren(foot);
    find('#sheet-aside').replaceChildren(...(aside ? [aside] : []));
    this.back = back;
    this.backButton.hidden = !back;
    this.sheet.classList.toggle('roomy', roomy);
    this.sheet.classList.toggle('full', full);
    this.sheet.classList.toggle('beside', beside);
    this.sheet.classList.toggle('typing', typing);
    this.sheet.style.left = this.sheet.style.top = '';
    this.besideMap = beside;
    this.typed = typing;
    const before = this.open;
    this.open = key;
    this.sheet.dataset.key = key;
    if (before && before !== key) this.actions.sheetClosed(before);
    write(find('#sheet h2'), title);
    this.sheet.setAttribute('aria-label', title);
    find('#sheet-body').replaceChildren(body);
    find('#sheet-body').scrollTop = 0;
    this.showOpen();
    this.measure();
  }

  /** The small board over the sheet, or over the strip of the terrain editor. All but the tabs
   * below it is dark, and a press there closes only the board. */
  openBoard({ title, top, text, foot }: HelpBoard): void {
    renew();
    this.toast('');
    write(find('#board h2'), title);
    find('#board').setAttribute('aria-label', title);
    find('#board-top').replaceChildren(...top);
    find('#board-text').replaceChildren(text);
    find('#board-foot').hidden = !foot;
    find('#board-foot').replaceChildren(...(foot ? [foot] : []));
    find('#shade').hidden = find('#board').hidden = false;
    find('#board-text').scrollTop = 0;
    if (this.desk) this.placeBoard();
    else this.sheet.inert = true;
  }

  /** With a mouse, the board lies beside the press. */
  private placeBoard(): void {
    const board = find('#board');
    const { activeElement } = document;
    const from = activeElement?.matches('button:focus-visible') ? activeElement.getBoundingClientRect() : new DOMRect(...this.pressed, 0, 0);
    putBeside(board, from, BOARD_GAP);
  }

  get boardOpen(): boolean {
    return !find('#board').hidden;
  }

  /** Put a window beside the last press of the mouse. */
  placeSheet(): void {
    if (this.desk) putBeside(this.sheet, new DOMRect(...this.pressed, 0, 0), SHEET_GAP);
  }

  closeBoard(): void {
    find('#shade').hidden = find('#board').hidden = true;
    this.sheet.inert = this.open === '';
  }

  closeSheet(): void {
    this.closeBoard();
    const before = this.open;
    if (!before) return;
    this.open = '';
    this.fixed = false;
    this.showOpen();
    this.measure();
    this.actions.sheetClosed(before);
  }

  private showOpen(): void {
    this.sheet.classList.toggle('open', this.open !== '');
    this.sheet.inert = this.open === '';
    // a text field in a closed sheet must not keep the keyboard
    if (!this.open && this.sheet.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    for (const [name, tab] of this.tabs) tab.classList.toggle('open', name === this.open);
  }

  showMeter(shown: boolean): void {
    this.meterShown = shown;
    change('meter', shown);
    find('#meter').hidden = !shown;
    if (shown) this.actions.resetMeter();
  }

  private async copyMeter(): Promise<void> {
    const cells = [...find('#meter-rows').children].map((cell) => cell.textContent);
    const lines = cells.flatMap((name, at) => (at % 2 ? [] : [`${name}: ${cells[at + 1]}`]));

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.toast('計測の数字をコピーしました');
    } catch {
      this.toast('コピーできませんでした。文字を長押しして選んでください');
    }
  }

  /** Pull the head of the sheet down to close it. */
  private dragSheet(): void {
    const head = find('#sheet-head');
    let start: number | null = null;
    let distance = 0;
    head.addEventListener('pointerdown', (event) => {
      if (this.desk || this.fixed || this.typed || (event.target as Element).closest('button')) return;
      start = event.clientY;
      distance = 0;
      head.setPointerCapture(event.pointerId);
      this.sheet.classList.add('held');
    });
    head.addEventListener('pointermove', (event) => {
      if (start === null) return;
      distance = Math.max(0, event.clientY - start);
      this.sheet.style.transform = `translateY(${distance}px)`;
    });
    const end = (): void => {
      if (start === null) return;
      start = null;
      this.sheet.classList.remove('held');
      this.sheet.style.transform = '';
      if (distance > CLOSE_DISTANCE) this.closeSheet();
    };
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }
}
