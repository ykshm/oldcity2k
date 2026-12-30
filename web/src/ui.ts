// The parts around the map: layout 1 of docs/web-port/design (status bar on
// top, tool groups below).
import { Speed, type Status } from './engine';
import { icon, type IconName } from './icons';

export interface Actions {
  setSpeed(speed: Speed): void;
  zoom(direction: 1 | -1): void;
  resetMeter(): void;
  /** Called when the parts change their size. */
  measured(covered: { top: number; bottom: number }): void;
}

const SPEEDS: [Speed, string][] = [
  [Speed.pause, '停止'],
  [Speed.turtle, 'ゆっくり'],
  [Speed.llama, 'ふつう'],
  [Speed.cheetah, '速い'],
  [Speed.swallow, '最速'],
];
const GROUPS: [string, IconName][] = [
  ['土地', 'dozer'],
  ['区画', 'zones'],
  ['交通', 'road'],
  ['電気水道', 'bolt'],
  ['施設', 'civic'],
];
const INFO = '情報';
/** The demand that fills a bar, as in the desktop version. */
const MOST_DEMAND = 2000;
const TOAST_MS = 2600;
/** How far down a sheet must go to close. */
const CLOSE_DISTANCE = 70;

const find = <T extends HTMLElement = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, html = ''): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = name;
  made.innerHTML = html;
  return made;
}

function button(name: string, html: string, label: string, run: () => void): HTMLButtonElement {
  const made = element('button', name, html);
  made.type = 'button';
  if (label) made.setAttribute('aria-label', label);
  made.addEventListener('click', run);
  return made;
}

/** Change the text only if it differs: this runs in each frame. */
function write(target: HTMLElement, text: string): void {
  if (target.textContent !== text) target.textContent = text;
}

const bars = (level: number): string =>
  `<span class="bars" aria-hidden="true">${SPEEDS.slice(1)
    .map((_, at) => `<i class="${at < level ? 'on' : ''}"></i>`)
    .join('')}</span>`;
const money = (value: number): string => `${value < 0 ? '-' : ''}$${Math.abs(value).toLocaleString('en-US')}`;

export class Interface {
  meterShown = false;
  private speed: Speed = Speed.pause;
  private running: Speed = Speed.llama;
  private toastTimer = 0;
  private readonly toggle: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly choices = find('#speeds');
  private readonly tabs = new Map<string, HTMLButtonElement>();
  private readonly sheet = find('#sheet');

  constructor(private readonly actions: Actions) {
    this.toggle = button('speed-toggle', '', '止める', () => this.choose(this.speed === Speed.pause ? this.running : Speed.pause));
    this.more = button('speed-more', '', '速さを選ぶ', () => this.showSpeeds(Boolean(this.choices.hidden)));
    find('#speed').append(this.toggle, this.more);
    find('#zoom').append(
      button('', icon('plus', 22), '拡大', () => actions.zoom(1)),
      button('', icon('minus', 22), '縮小', () => actions.zoom(-1)),
    );

    for (const [name, picture] of [...GROUPS, [INFO, 'info'] as [string, IconName]]) {
      const tab = button('tab', `${icon(picture, 26)}<span>${name}</span>`, '', () => {
        this.showSpeeds(false);
        if (name === INFO) this.showSheet(!this.sheetOpen);
        else {
          this.showSheet(false);
          this.toast(`「${name}」の建設は、次の段階で作ります`);
        }
      });
      this.tabs.set(name, tab);
      find('#tools').append(tab);
    }

    find('#sheet-close').innerHTML = icon('close');
    find('#sheet-close').addEventListener('click', () => this.showSheet(false));
    find('#meter-toggle').addEventListener('click', () => {
      this.showMeter(!this.meterShown);
      this.showSheet(false);
    });
    find('#meter-close').innerHTML = icon('close', 20);
    find('#meter-close').addEventListener('click', () => this.showMeter(false));
    find('#meter-reset').addEventListener('click', () => actions.resetMeter());
    find('#meter-copy').addEventListener('click', () => void this.copyMeter());
    this.dragSheet();

    const measure = (): void => {
      const [bar, tools, whole] = ['#bar', '#tools', '#game'].map((name) => find(name).getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
      actions.measured({ top: bar.bottom - whole.top, bottom: whole.bottom - tools.top });
    };
    const observer = new ResizeObserver(measure);
    for (const name of ['#game', '#bar', '#tools']) observer.observe(find(name));
    measure();
  }

  private get sheetOpen(): boolean {
    return this.sheet.classList.contains('open');
  }

  /** A finger went to the map: fold what covers it. */
  mapTouched(): void {
    this.showSpeeds(false);
    this.showSheet(false);
  }

  update(status: Status): void {
    const funds = money(status.funds);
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

  toast(text: string): void {
    const toast = find('#toast');
    toast.textContent = text;
    toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.remove('on'), TOAST_MS);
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

  private choose(speed: Speed): void {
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
    if (shown) this.showSheet(false);
  }

  private showSheet(shown: boolean): void {
    if (shown) find('#toast').classList.remove('on');
    this.sheet.classList.toggle('open', shown);
    this.sheet.inert = !shown;
    this.tabs.get(INFO)!.classList.toggle('open', shown);
  }

  private showMeter(shown: boolean): void {
    this.meterShown = shown;
    find('#meter').hidden = !shown;
    find('#meter-toggle').setAttribute('aria-checked', String(shown));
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
      if ((event.target as Element).closest('button')) return;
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
      if (distance > CLOSE_DISTANCE) this.showSheet(false);
    };
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }
}
