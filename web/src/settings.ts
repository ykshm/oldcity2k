// The settings of the player, and the font made of dots.
//
// `data-font` on the root element switches the sizes and the font in style.css. The
// script in the head of index.html sets it before the first picture. The setting of a
// new player is `data-default-font` there: that is the only place of it.

export type Font = 'smooth' | 'pixel';
/** The screen for a phone or the one for a mouse, or the one that fits the window. */
export type Screen = 'auto' | 'phone' | 'desk';
const SCREENS: readonly unknown[] = ['auto', 'phone', 'desk'];
interface Settings {
  font: Font;
  screen: Screen;
  /** Show the numbers of the meter. */
  meter: boolean;
  /** Play the sounds. */
  sound: boolean;
  /** Move the water and the traffic. */
  animation: boolean;
  /** What the map leaves out: a sum of `HIDE`. */
  hidden: number;
  /** Show the signs. */
  signs: boolean;
}

/** The script in index.html reads this too. */
const KEY = 'oldcity2k';
const PIXEL_FONT = '"Old City Pixel"';
const SMOOTH_FONTS = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
/** The dots in the height of a character. */
const DOTS = 12;

const root = document.documentElement;
const settings: Settings = { font: root.dataset.defaultFont === 'pixel' ? 'pixel' : 'smooth', screen: 'auto', meter: false, sound: true, animation: true, hidden: 0, signs: true };
try {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
  if (kept.font === 'smooth' || kept.font === 'pixel') settings.font = kept.font;
  if (SCREENS.includes(kept.screen)) settings.screen = kept.screen!;
  if (typeof kept.meter === 'boolean') settings.meter = kept.meter;
  if (typeof kept.sound === 'boolean') settings.sound = kept.sound;
  if (typeof kept.animation === 'boolean') settings.animation = kept.animation;
  if (Number.isInteger(kept.hidden)) settings.hidden = kept.hidden! & 31;
  if (typeof kept.signs === 'boolean') settings.signs = kept.signs;
} catch {
  // nothing is kept, or the browser does not allow it
}

export const setting = <Name extends keyof Settings>(name: Name): Settings[Name] => settings[name];

export function change<Name extends keyof Settings>(name: Name, value: Settings[Name]): void {
  settings[name] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // it holds until the page goes
  }
  if (name === 'font') applyFont();
}

const listeners: (() => void)[] = [];
/** Texts got another size: draw and measure them again. */
export const onFontChange = (listener: () => void): void => void listeners.push(listener);

/** Until the font made of dots is here, or without it, the smooth one shows. */
export function applyFont(): void {
  const tell = (): void => listeners.forEach((listener) => listener());
  root.dataset.font = settings.font;
  tell();
  if (settings.font !== 'pixel') return;
  Promise.all(['400', '700'].map((weight) => document.fonts.load(`${weight} ${DOTS}px ${PIXEL_FONT}`, '街'))).then(tell, () => undefined);
}

/** The font of a canvas for a bold text of about `size` CSS pixels. Each dot covers whole pixels of the canvas. */
export function canvasFont(size: number, density: number): string {
  if (settings.font === 'smooth') return `700 ${size}px ${SMOOTH_FONTS}`;
  const dotted = DOTS * Math.max(1, Math.ceil((size * density) / DOTS - 0.5));
  return `700 ${dotted / density}px ${PIXEL_FONT}, ${SMOOTH_FONTS}`;
}
