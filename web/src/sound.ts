// The sounds. The number of a sound is the name of its file, 500 to 529. The page
// fetches the files after the city shows, and unpacks a sound when it plays first.
// Safari lets a page play only after a finger touched it. Without the files, or
// without sound in the browser, the game goes on.
import type { CityEvent, View } from './engine';
import { SoundGate } from './soundgate';

const [FIRST, LAST] = [500, 529];
/** The sounds that the page names itself. */
export const Heard = { error: 501, zone: 503, explode: 504, click: 505, tractor: 508, taxUp: 512, taxDown: 513, terrain: 529 } as const;
/** The volume of the desktop version for a new player. */
const VOLUME = 0.8;
/** More sounds than this do not play at the same time. The loop is not one of them. */
const MOST_VOICES = 8;
/** A sound that starts while the browser still wakes up plays a little later. After this it does not. */
const WAKING_MS = 1000;
/** The gate must not run on at once after a pause of the page. */
const LONGEST_FRAME = 100;
/** An earthquake explodes again after these times (city_effect_timing.gd). */
const RUMBLES = [1100, 2200];
/** The smallest view in which a moving object is heard, by its type (view/isometric/constants.gd).
 * No view has the number 3. */
const THING_VIEWS = [0, 0, 2, 0, 0, 0, 1, 0, 0, 2, 2, 2, 2, 3, 0, 0, 2];
/** The buttons that click in the desktop version: its toolbar with the units, first screen and settings. */
const CLICKS = '#tools button, #zoom button, #turn button, #layers button, #start button, .tool:not([aria-disabled]), .unit:not([aria-disabled=true]), #sheet:has(.settings) button';
/** What Safari takes for a touch that allows sound. */
const TOUCHES = ['touchend', 'pointerup', 'click', 'keydown'];

/** One channel with 16 bits, as web/build.mjs writes it. */
function readWave(file: ArrayBuffer): { rate: number; samples: Int16Array } {
  const view = new DataView(file);
  const name = (at: number): number => view.getUint32(at);
  if (name(0) !== 0x52494646 || name(8) !== 0x57415645) throw new Error('not a WAV file');
  let rate = 0;
  for (let at = 12; at + 8 <= file.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    if (name(at) === 0x666d7420) {
      if (view.getUint16(at + 8, true) !== 1 || view.getUint16(at + 10, true) !== 1 || view.getUint16(at + 22, true) !== 16) throw new Error('another kind of WAV');
      rate = view.getUint32(at + 12, true);
    }
    if (name(at) === 0x64617461 && rate) return { rate, samples: new Int16Array(file, at + 8, Math.min(size, file.byteLength - at - 8) >> 1) };
    at += 8 + size + (size % 2);
  }
  throw new Error('no sound in the file');
}

export class Sound {
  /** How often each sound started, for the checks in docs/web-port. */
  readonly played: Record<number, number> = {};
  private context: AudioContext | null = null;
  private volume: GainNode | null = null;
  private readonly files = new Map<number, ReturnType<typeof readWave>>();
  private readonly buffers = new Map<number, AudioBuffer>();
  private readonly gate = new SoundGate();
  private readonly voices = new Set<AudioBufferSourceNode>();
  private loop: { id: number; source: AudioBufferSourceNode } | null = null;
  private rumbles: number[] = [];
  private loading = false;
  private wokenAt = 0;
  private last = 0;

  constructor(private on: boolean) {
    // every time: a phone call or another app can stop the sound
    for (const name of TOUCHES) window.addEventListener(name, () => this.wake(), { capture: true, passive: true });
    document.addEventListener('click', (event) => event.target instanceof Element && event.target.closest(CLICKS) && this.start(Heard.click), true);
    window.addEventListener('online', () => void this.load());
  }

  /** For the checks in docs/web-port. */
  get facts(): { state: string; loop: number | null; files: number; unpacked: number; bytes: number; voices: number } {
    const bytes = [...this.buffers.values()].reduce((sum, { length }) => sum + length * 4, 0);
    return { state: this.context?.state ?? 'none', loop: this.loop?.id ?? null, files: this.files.size + this.buffers.size, unpacked: this.buffers.size, bytes, voices: this.voices.size };
  }

  // ---- the setting and the page ----

  turn(on: boolean): void {
    this.on = on;
    if (on) {
      this.wake();
      void this.load();
    } else {
      this.stop();
      this.context?.suspend().catch(() => undefined);
    }
  }

  pageShown(shown: boolean): void {
    if (!shown) this.context?.suspend().catch(() => undefined);
    else if (this.context) this.wake();
    if (shown) void this.load();
  }

  /** Begin or go on, from a touch of the player. */
  private wake(): void {
    if (!this.on || document.hidden || this.context?.state === 'running') return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      this.context ??= this.open();
      this.wokenAt = performance.now();
      this.context.resume().catch(() => undefined);
    } catch {
      // this browser plays no sound
    }
  }

  private open(): AudioContext {
    // play beside the music of another app, and follow the silent switch of the phone
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = 'ambient';
    const context = new AudioContext();
    this.volume = context.createGain();
    this.volume.gain.value = VOLUME;
    this.volume.connect(context.destination);
    return context;
  }

  /** Fetch the files one after another. After a failure, the rest waits until the page
   * shows again or the network comes back. */
  async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      for (let id = FIRST; id <= LAST && this.on; id++) {
        if (this.files.has(id) || this.buffers.has(id)) continue;
        const response = await fetch(`sounds/${id}.wav`);
        if (!response.ok) break;
        this.files.set(id, readWave(await response.arrayBuffer()));
      }
    } catch {
      // the game goes on without them
    }
    this.loading = false;
  }

  // ---- what happens in the game ----

  /** Sounds that the player causes. */
  play(ids: readonly number[]): void {
    for (const id of ids) this.request(id, false, false);
  }

  /** A sound of the city. `view` is the size of the pictures, or null when no moving object shows. */
  happened({ id, plays, thing }: Extract<CityEvent, { kind: 'sound' }>, view: View | null): void {
    if (!this.awake) return;
    if (id === 0) this.endLoop();
    else if (thing >= 0 && (view === null || view < (THING_VIEWS[thing] ?? Infinity))) return;
    else if (plays !== 0) {
      this.gate.requestLoop(id, plays);
      this.followLoop();
    } else this.request(id, thing >= 0, true);
  }

  /** An earthquake: the desktop version repeats its explosion while the picture shakes. */
  rumble(): void {
    this.rumbles.forEach(clearTimeout);
    this.rumbles = RUMBLES.map((time) => window.setTimeout(() => this.play([Heard.explode]), time));
  }

  /** The disaster ended, or another city opened. */
  endLoop(): void {
    this.rumbles.forEach(clearTimeout);
    this.gate.endLoop();
    this.followLoop();
  }

  /** Runs in each frame. */
  tick(now: number): void {
    this.gate.advance(Math.min(Math.max(now - this.last, 0), LONGEST_FRAME));
    this.last = now;
    this.followLoop();
  }

  /** End every sound at once. */
  stop(): void {
    this.rumbles.forEach(clearTimeout);
    this.gate.stop();
    this.followLoop();
    for (const voice of this.voices) {
      voice.stop();
      voice.disconnect();
    }
    // a context that rests does not tell that they ended
    this.voices.clear();
  }

  // ---- playing ----

  /** Sounds play now, or in a moment. */
  private get awake(): boolean {
    return this.on && this.context !== null && (this.context.state === 'running' || performance.now() - this.wokenAt < WAKING_MS);
  }

  private request(id: number, thing: boolean, city: boolean): void {
    // a sound without its file must not hold back the next one
    if (this.awake && this.unpack(id) && this.gate.request(id, thing, city)) this.start(id);
  }

  private start(id: number): void {
    if (!this.awake || this.voices.size >= MOST_VOICES) return;
    const source = this.source(id);
    if (!source) return;
    this.voices.add(source);
    source.onended = () => {
      source.disconnect();
      this.voices.delete(source);
    };
    source.start();
  }

  /** Make the loop that plays the one of the gate. Its file may still be on the way. */
  private followLoop(): void {
    const id = this.gate.loop;
    if ((this.loop?.id ?? null) === id) return;
    if (this.loop) {
      this.loop.source.stop();
      this.loop.source.disconnect();
      this.loop = null;
    }
    const source = id !== null && this.awake ? this.source(id) : null;
    if (!source) return;
    source.loop = true;
    source.start();
    this.loop = { id: id!, source };
  }

  private source(id: number): AudioBufferSourceNode | null {
    const buffer = this.unpack(id);
    if (!buffer) return null;
    const source = this.context!.createBufferSource();
    source.buffer = buffer;
    source.connect(this.volume!);
    this.played[id] = (this.played[id] ?? 0) + 1;
    return source;
  }

  /** `decodeAudioData` would take more memory: it changes a sound to the rate of the device. */
  private unpack(id: number): AudioBuffer | null {
    const file = this.files.get(id);
    if (file) {
      const buffer = this.context!.createBuffer(1, file.samples.length, file.rate);
      const values = buffer.getChannelData(0);
      for (let at = 0; at < values.length; at++) values[at] = file.samples[at]! / 32768;
      this.buffers.set(id, buffer);
      this.files.delete(id);
    }
    return this.buffers.get(id) ?? null;
  }
}
