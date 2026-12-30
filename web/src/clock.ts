// Lets the city's time pass in small steps, so that one frame never takes long.
import { Speed, type Engine, type Status } from './engine';
import type { Meter } from './meter';

/** The time of one call. The fastest speed runs one day in each call, so this
 * also makes it independent of the refresh rate of the screen. */
const STEP = 16;
/** Time that a slow frame leaves over. More than this is dropped. */
const MOST_WAITING = 100;
/** The longest calculation in one frame. */
const BUDGET = 6;

export class Clock {
  /** `refresh` reads it first, when a city is open. */
  status!: Status;
  private waiting = 0;

  constructor(
    private readonly engine: Engine,
    private readonly meter: Meter,
    private readonly asked: (question: number) => void,
  ) {}

  get running(): boolean {
    return this.status.speed !== Speed.pause && this.status.ended === 0;
  }

  setSpeed(speed: Speed): void {
    this.engine.setSpeed(speed);
    this.waiting = 0;
    this.status = this.engine.status();
  }

  /** Read the status again, after an edit. */
  refresh(): void {
    this.status = this.engine.status();
  }

  /** Returns true if the city may look different. */
  advance(delta: number, now: number): boolean {
    if (!this.running) return false;
    this.waiting = Math.min(this.waiting + delta, MOST_WAITING);
    const start = performance.now();
    const before = this.status.ageInDays;
    let end = start;
    let moved = false;

    while (this.waiting >= STEP && end - start < BUDGET && this.running) {
      this.waiting -= STEP;
      this.engine.advance(STEP, now);
      this.status = this.engine.status();
      moved ||= this.status.baseTicks + this.status.days + this.status.disasterTicks > 0;

      if (this.status.question) {
        const { question } = this.status;
        this.engine.answer(false);
        this.status = this.engine.status();
        this.asked(question);
        moved = true;
      }

      const last = end;
      end = performance.now();
      this.meter.step(end - last);
    }

    this.meter.calculated(end - start, this.status.ageInDays - before);
    return moved;
  }
}
