// The pictures of the graphics pack for cards, queries and pale buildings.
import type { Card } from './catalog';
import { element } from './dom';
import type { Engine } from './engine';
import { icon } from './icons';

export class Pictures {
  private readonly known = new Map<number, HTMLCanvasElement>();

  constructor(private readonly engine: Engine) {}

  /** The one canvas of a sprite. */
  readonly sprite = (id: number): HTMLCanvasElement => {
    let canvas = this.known.get(id);
    if (!canvas) {
      const image = this.engine.sprite(id);
      canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      canvas.getContext('2d')!.putImageData(image, 0, 0);
      this.known.set(id, canvas);
    }
    return canvas;
  };

  /** A new picture for a place in the page, at most `size` pixels high. */
  picture(id: number, size: number): HTMLCanvasElement {
    const source = this.sprite(id);
    const canvas = element('canvas', `art${source.width === 32 ? ' flat' : ''}`);
    [canvas.width, canvas.height] = [source.width, source.height];
    canvas.getContext('2d')!.drawImage(source, 0, 0);
    canvas.style.setProperty('--a', `${size}px`);
    canvas.setAttribute('aria-hidden', 'true');
    return canvas;
  }

  art(card: Card, size: number): HTMLElement {
    const box = element('span', 'tool-art', typeof card.art === 'number' ? '' : icon(card.art, Math.round(size * 0.7)));
    if (typeof card.art === 'number') box.append(this.picture(card.art, size));
    return box;
  }
}
