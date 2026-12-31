// The line about the weather at the top of the info sheet.
import { element, write } from './dom';
import type { Engine } from './engine';
import { WEATHER, WEATHER_NOW } from './small-texts';

/** `update` reads the weather again. It shows nothing for a number without a name. */
export function weatherLine(engine: Engine): { line: HTMLElement; update: () => void } {
  const line = element('p', 'weather', WEATHER_NOW);
  const name = element('b');
  line.append(name);
  const update = (): void => {
    const text = WEATHER[engine.weather()] ?? '';
    write(name, text);
    line.hidden = !text;
  };
  update();
  return { line, update };
}
