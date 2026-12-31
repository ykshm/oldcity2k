// The cities of the player: which one is open, and when it is saved.
import { Speed, type Engine, type Founding } from './engine';
import type { NewsEntry } from './news';
import { FORMAT, Store, type CityRecord } from './store';
import { copyName, LONGEST_NAME, NEW_NAME } from './texts';

/** The least time between two saves, except when the page goes away. */
const SAVE_MS = 5000;
/** The days that a file of the player must run before it opens. */
const TRIAL_DAYS = 30;

export interface Current {
  id: string;
  name: string;
  /** Zero before the first save. */
  savedAt: number;
}

export interface Hooks {
  /** Another city is open in the engine: show it. */
  opened(place: CityRecord['place'], fresh: boolean, news: NewsEntry[]): void;
  place(): CityRecord['place'];
  news(): NewsEntry[];
  /** Called once when saving begins to fail. */
  saveFailed(full: boolean): void;
}

export class Cities {
  current: Current | null = null;
  /** The last save did not work. */
  failing = false;
  /** The terrain editor is open. The city was saved before, and the engine cannot save it now. */
  held = false;
  /** The number of saves, for the checks in docs/web-port. */
  saves = 0;
  readonly store = new Store();
  private wanted = false;
  private savedAt = -Infinity;
  private asked = false;

  constructor(
    private readonly engine: Engine,
    private readonly hooks: Hooks,
  ) {}

  /** Save soon. */
  request(): void {
    this.wanted = true;
  }

  /** Once for each frame. */
  tick(now: number): void {
    if (this.wanted && now - this.savedAt >= SAVE_MS) void this.save();
  }

  /** Save the open city now. False when it did not work. */
  async save(): Promise<boolean> {
    const { current } = this;
    if (!current) return true;
    if (this.held) return !this.failing;
    this.wanted = false;
    this.savedAt = performance.now();
    const time = Date.now();

    try {
      await this.store.put(this.record(current, time), true);
    } catch (error) {
      const before = this.failing;
      this.failing = true;
      if (!before) this.hooks.saveFailed(error instanceof DOMException && error.name === 'QuotaExceededError');
      return false;
    }

    current.savedAt = time;
    this.failing = false;
    this.saves++;
    if (!this.asked) {
      this.asked = true;
      // ask the browser to keep the cities when the device needs space
      navigator.storage?.persist?.().catch(() => undefined);
    }
    return true;
  }

  private record({ id, name }: Current, savedAt: number): CityRecord {
    const { city, state } = this.engine.saveGame();
    const { year, month, population, funds, difficulty } = this.engine.summary(city);
    return { format: FORMAT, id, name, savedAt, city, state, year, month, population, funds, difficulty, place: this.hooks.place(), news: this.hooks.news() };
  }

  rename(name: string): void {
    if (!this.current) return;
    this.current.name = tidy(name) || this.current.name;
    void this.save();
  }

  /** A name that no other city has. */
  async unused(name: string): Promise<string> {
    const names = new Set((await this.store.list().catch(() => [])).map((city) => city.name));
    if (this.current) names.add(this.current.name);
    let found = name;
    for (let count = 2; names.has(found); count++) found = `${name}${count}`;
    return found;
  }

  /** Go on with a saved city. False when only the plain city could open. It throws for a broken one. */
  open(record: CityRecord): boolean {
    const whole = this.engine.openGame(record, Date.now());
    this.enter({ id: record.id, name: record.name, savedAt: record.savedAt }, record.place, false, record.news);
    return whole;
  }

  /** Show a city that nobody plays, behind the first screen. */
  backdrop(file: ArrayBuffer): void {
    this.current = null;
    this.engine.openCity(file, 1);
    this.engine.setSpeed(Speed.pause);
    this.hooks.opened(null, false, []);
  }

  /** Begin with a city file. It throws for a broken one. */
  async begin(file: ArrayBuffer, name: string, speed?: Speed): Promise<void> {
    const own = await this.unused(tidy(name) || NEW_NAME);
    this.engine.openCity(file, Date.now());
    if (speed) this.engine.setSpeed(speed);
    this.enter({ id: newId(), name: own, savedAt: 0 }, null, false);
    await this.save();
  }

  /** Begin on the terrain that the engine made. */
  async found(founding: Omit<Founding, 'mayor'>): Promise<void> {
    const name = await this.unused(tidy(founding.name) || NEW_NAME);
    this.engine.foundCity({ ...founding, name, mayor: '' });
    this.enter({ id: newId(), name, savedAt: 0 }, null, true);
    await this.save();
  }

  /** Keep a copy of a city as another one. It gives the name of the copy. */
  async copy(id: string): Promise<string> {
    if (id === this.current?.id && !(await this.save())) throw new Error('The city could not be saved');
    const record = await this.store.get(id);
    if (!record) throw new Error('The city is gone');
    const name = await this.unused(copyName(record.name));
    await this.store.put({ ...record, id: newId(), name, savedAt: Date.now() }, false);
    return name;
  }

  async remove(id: string): Promise<void> {
    if (id === this.current?.id) this.current = null;
    await this.store.remove(id);
  }

  /** Run a file of the player in an engine of its own first: a broken one can stop its engine for good. */
  async try(file: ArrayBuffer): Promise<void> {
    const trial = await this.engine.another();
    trial.openCity(file, 1);
    trial.setSpeed(Speed.cheetah);
    let now = 0;
    for (let turn = 0; turn < TRIAL_DAYS; turn++) {
      trial.advance(200, (now += 200));
      if (trial.status().question) trial.answer(false);
    }
  }

  private enter(current: Current, place: CityRecord['place'], fresh: boolean, news: NewsEntry[] = []): void {
    this.current = current;
    this.wanted = false;
    this.hooks.opened(place, fresh, news);
  }
}

const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** One line, without spaces at the ends, and not too long. */
export const tidy = (name: string): string => [...name.replace(/\s+/g, ' ').trim()].slice(0, LONGEST_NAME).join('').trim();
