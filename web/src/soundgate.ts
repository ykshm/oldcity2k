// Which sounds play: a sound does not repeat at once, moving objects and events
// of the city wait before the same sound plays again, and one loop plays beside
// them. The same rules as native/core/audio/src/wave_gate.rs and sound_loop.rs.

const FIRST = 500;
const EXPLODE = 504;
const FLOOD = 511;
const SIREN = 520;
/** The helicopter, ship, airplane that takes off and lands, train and sailboat. */
const VEHICLES = [510, 517, 518, 519, 524, 527];
const TICK_MS = 200;
const LEAST_TICKS = 3;
const VEHICLE_WAIT = 15000;
const EVENT_WAIT = 10000;
const EVENT_WAITS: Record<number, number> = { [FLOOD]: 3000, [EXPLODE]: 1000 };
/** The time that the rules give to each sound from 500 on. The files last another time. */
const DURATIONS = [
  492, 153, 1485, 129, 1156, 221, 1064, 1657, 1510, 1511, 2264, 886, 2766, 2203, 473, 625, 782, 1223, 2444, 1308, 2468, 971, 2194, 1414, 2338,
  1165, 1937, 2359, 1510, 1613,
];

/** The ticks of a sound, or 0 for a number without a sound. */
const ticksOf = (id: number): number => {
  const time = DURATIONS[id - FIRST];
  return time === undefined ? 0 : Math.floor(time / TICK_MS) + 1;
};

export class SoundGate {
  /** The sound that loops now. */
  loop: number | null = null;
  /** The loop that starts after the siren. */
  private queued: number | null = null;
  private loopTicks = 0;
  private current: number | null = null;
  private ticks = 0;
  private rest = 0;
  private readonly vehicleWaits = new Map<number, number>();
  private readonly eventWaits = new Map<number, number>();

  /** True when the sound plays now. `thing`: a moving object makes it. `city`: the city
   * makes it, and not the player. */
  request(id: number, thing: boolean, city: boolean): boolean {
    const total = ticksOf(id);
    if (total === 0) return false;
    const vehicle = thing && VEHICLES.includes(id);
    const waits = vehicle ? this.vehicleWaits : thing || city ? this.eventWaits : null;
    if (waits?.has(id)) return false;
    if (this.current === id && this.ticks > 0 && total - this.ticks < LEAST_TICKS) return false;
    [this.current, this.ticks] = [id, total];
    waits?.set(id, vehicle ? VEHICLE_WAIT : (EVENT_WAITS[id] ?? EVENT_WAIT));
    return true;
  }

  /** Loop a sound for `plays` plays, or until `endLoop` when `plays` is below 1. */
  requestLoop(id: number, plays: number): void {
    if (ticksOf(id) === 0 || this.loop === id) return;
    if (this.loop === SIREN && this.loopTicks > 0) this.queued = id;
    else [this.loop, this.loopTicks] = [id, ticksOf(id) * Math.max(0, plays)];
  }

  endLoop(): void {
    [this.loop, this.queued, this.loopTicks] = [null, null, 0];
  }

  advance(delta: number): void {
    for (const waits of [this.vehicleWaits, this.eventWaits]) {
      for (const [id, left] of waits) {
        if (left > delta) waits.set(id, left - delta);
        else waits.delete(id);
      }
    }
    for (this.rest += delta; this.rest >= TICK_MS; this.rest -= TICK_MS) {
      if (this.loopTicks > 0 && --this.loopTicks === 0) [this.loop, this.queued] = [this.queued, null];
      if (this.ticks > 0) this.ticks--;
    }
  }

  stop(): void {
    this.endLoop();
    this.vehicleWaits.clear();
    this.eventWaits.clear();
    [this.current, this.ticks, this.rest] = [null, 0, 0];
  }
}
