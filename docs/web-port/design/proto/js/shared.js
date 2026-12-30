import { h, btn } from './ui.js';
import { icon } from './icons.js';
import { stepZoom } from './view.js';
export function zoomPair() {
  const el = h('div', 'zoom-pair');
  el.append(btn('', icon('plus', 22), '拡大', () => stepZoom(1)), btn('', icon('minus', 22), '縮小', () => stepZoom(-1)));
  return el;
}
