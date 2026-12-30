// 絵の読み込み。1枚ずつ相対パスで読む。
import { SPRITES } from './catalog.js';
export const IMG = {};
export const srcOf = (id) => `assets/${id}.png`;
export function loadSprites(onProgress) {
  let done = 0;
  return Promise.all(SPRITES.map((id) => new Promise((resolve) => {
    const im = new Image();
    im.onload = () => { IMG[id] = im; onProgress(++done / SPRITES.length); resolve(); };
    im.onerror = () => { onProgress(++done / SPRITES.length); resolve(); };
    im.src = srcOf(id);
  })));
}
