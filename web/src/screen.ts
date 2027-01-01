// Which of the two screens the page shows: the one for a phone, or the one for a mouse
// (docs/web-port/pc.md). `data-screen="desk"` on the root element switches desk.css.
import { setting } from './settings';

/** The least width of the screen for a mouse, when the player lets the page choose. */
const LEAST_WIDTH = 1100;
/** A phone shows this width when its player wants the screen for a mouse. */
const PHONE_VIEWPORT = 'width=1280, user-scalable=no, viewport-fit=cover';

const root = document.documentElement;
const mouse = matchMedia('(pointer: fine)');
const viewport = document.querySelector<HTMLMetaElement>('meta[name=viewport]')!;
const usual = viewport.content;
const listeners: (() => void)[] = [];
let desk = false;

/** The screen for a mouse shows. */
export const isDesk = (): boolean => desk;

/** Runs after each change from one screen to the other. */
export const onScreenChange = (listener: () => void): void => void listeners.push(listener);

/** Look at the window and at the setting again. */
export function chooseScreen(): void {
  const wanted = setting('screen');
  const wide = wanted === 'desk' && !mouse.matches ? PHONE_VIEWPORT : usual;
  if (viewport.content !== wide) viewport.content = wide;
  const next = wanted === 'desk' || (wanted === 'auto' && window.innerWidth >= LEAST_WIDTH && mouse.matches);
  if (next === desk) return;
  desk = next;
  if (desk) root.dataset.screen = 'desk';
  else delete root.dataset.screen;
  listeners.forEach((listener) => listener());
}

/** Begin to follow the window. */
export function followScreen(): void {
  window.addEventListener('resize', chooseScreen);
  mouse.addEventListener('change', chooseScreen);
  chooseScreen();
}
