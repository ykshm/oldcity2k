// The page of the graphs: one line, with its newest, highest and lowest value.
import { element, write } from './dom';
import type { Graph } from './engine';
import { GRAPH_PAGE, GRAPH_TEXTS, INFO_TITLES, UNITS_OF_VALUES } from './info-texts';
import type { InfoPage } from './info';
import { segments } from './newcity';
import { chips, sums } from './parts';

type Period = keyof Graph;
/** The months between two values. The first value is of the first month of the city. */
const STEPS: Record<Period, number> = { year: 1, decade: 6, century: 60 };
/** How many values lie between two dates below the graph. */
const DATES: Record<Period, number> = { year: 3, decade: 4, century: 4 };
const [DAYS_IN_MONTH, MONTHS] = [25, 12];
/** The day of the month on which the city takes the values. */
const GRAPH_DAY = 21;
/** The graph, in CSS pixels. In a low window its whole height must fit above the tools. */
const [TOP, BELOW, RIGHT] = [10, 26, 10];
const [HIGH, LOW, LOW_WINDOW] = [176, 156, 620];
/** In a window that the player can make larger it takes the room that is left, and at least this. */
const LEAST = 110;
const SVG = 'http://www.w3.org/2000/svg';

/** What the player looked at last. */
const chosen = { graph: 0, period: 'year' as Period };

/** Large numbers in 万 and 億, for the axis. */
function short(value: number): string {
  const [unit, name] = value >= 1e8 ? [1e8, '億'] : value >= 1e4 ? [1e4, '万'] : [1, ''];
  return `${(value / unit).toLocaleString('en-US', { maximumFractionDigits: 4 })}${name}`;
}

function valueText(graph: number, value: number): string {
  const kind = GRAPH_TEXTS[graph]![1];
  if (kind === 'thousands') return UNITS_OF_VALUES.people(short(value * 1000));
  return UNITS_OF_VALUES[kind](value.toLocaleString('en-US'));
}

/** Even numbers from below the lowest value to above the highest one. */
export function ticksOf(least: number, most: number): number[] {
  // a line that comes near nothing begins there
  const from = least < most * 0.6 || least === most ? 0 : least;
  const rough = Math.max(1, (most - from) / 3);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((part) => part * power >= rough)! * power;
  const first = Math.floor(from / step) * step;
  const count = Math.max(1, Math.ceil((most - first) / step));
  return Array.from({ length: count + 1 }, (_, at) => first + at * step);
}

/** How many months of values the city has. */
export const monthsOf = (ageInDays: number): number => Math.max(0, Math.floor((ageInDays - GRAPH_DAY) / DAYS_IN_MONTH) + 1);

function shape(name: string, values: Record<string, string | number>, text = ''): SVGElement {
  const made = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(values)) made.setAttribute(key, String(value));
  made.textContent = text;
  return made;
}

export const graphsPage: InfoPage = {
  id: 'graphs',
  title: INFO_TITLES.graphs,
  icon: 'graph',
  open: (place) => {
    const { engine } = place;
    const body = element('div', 'stack graphs');
    const card = element('div', 'graph');
    const head = element('div', 'graph-head');
    const [date, value] = [element('small'), element('b')];
    head.append(date, value);
    const plot = document.createElementNS(SVG, 'svg');
    plot.setAttribute('role', 'img');
    card.append(head, plot);
    const ends = sums([GRAPH_PAGE.most, GRAPH_PAGE.least]);
    const note = element('p', 'note');
    /** The value under the finger, counted from the newest one. */
    let touched: number | null = null;
    /** The place of each value on the screen. */
    let places: number[] = [];

    const update = (): void => {
      const { graph, period } = chosen;
      const step = STEPS[period];
      const { ageInDays, year } = place.status();
      const all = engine.graphs()[graph]![period];
      const months = monthsOf(ageInDays);
      const last = Math.floor((months - 1) / step);
      const values = months ? all.slice(0, last + 1) : [];
      const start = year - Math.floor(ageInDays / (DAYS_IN_MONTH * MONTHS));
      const when = (at: number): string => {
        const month = (last - at) * step;
        return GRAPH_PAGE.month(start + Math.floor(month / MONTHS), (((month % MONTHS) + MONTHS) % MONTHS) + 1);
      };
      const [most, least] = [Math.max(...values), Math.min(...values)];
      const name = GRAPH_TEXTS[graph]![0];

      write(note, GRAPH_TEXTS[graph]![2]);
      const shown = touched !== null && touched < values.length ? touched : 0;
      write(date, values.length ? `${name} ${when(shown)}` : name);
      write(value, values.length ? valueText(graph, values[shown]!) : GRAPH_PAGE.empty);
      value.classList.toggle('none', values.length === 0);
      [most, least].forEach((end, at) => write(ends.values[at]!, values.length ? valueText(graph, end) : '-'));
      plot.setAttribute('aria-label', `${name} ${value.textContent}`);

      // ---- the picture ----
      const width = card.clientWidth - 24;
      const room = place.room(plot);
      const height = room ? Math.max(LEAST, room.height) : window.innerHeight < LOW_WINDOW ? LOW : HIGH;
      plot.setAttribute('viewBox', `0 0 ${width} ${height}`);
      plot.setAttribute('width', String(width));
      plot.setAttribute('height', String(height));
      plot.replaceChildren();
      const text = (label: string, x: number, y: number, anchor: string): SVGTextElement => {
        const made = shape('text', { x, y, 'text-anchor': anchor }, label) as SVGTextElement;
        plot.append(made);
        return made;
      };
      const unit = GRAPH_TEXTS[graph]![1] === 'thousands' ? 1000 : 1;
      const ticks = values.length ? ticksOf(least, most) : [0, 1];
      const [low, high] = [ticks[0]!, ticks[ticks.length - 1]!];
      const y = (at: number): number => TOP + ((high - at) / (high - low)) * (height - TOP - BELOW);
      const labels = values.length ? ticks.map((tick) => text(short(tick * unit), 0, y(tick) + 4, 'end')) : [];
      const left = Math.ceil(Math.max(0, ...labels.map((label) => label.getComputedTextLength()))) + (labels.length ? 8 : 0);
      labels.forEach((label) => label.setAttribute('x', String(left - 8)));
      for (const tick of ticks) plot.append(shape('line', { x1: left, x2: width, y1: y(tick), y2: y(tick), class: tick === low ? 'base' : 'grid' }));

      const x = (at: number): number => width - RIGHT - (at * (width - RIGHT - left - RIGHT)) / (all.length - 1);
      places = all.map((_, at) => x(at));
      for (let at = 0; at < all.length; at++) {
        const own = last - at;
        if (!months || own % DATES[period] !== 0) continue;
        const month = ((own * step) % MONTHS) + (own < 0 && (own * step) % MONTHS !== 0 ? MONTHS : 0);
        const itsYear = start + Math.floor((own * step) / MONTHS);
        const label = text(month === 0 ? GRAPH_PAGE.year(itsYear) : GRAPH_PAGE.monthOnly(month + 1), 0, height - 6, 'middle');
        const half = label.getComputedTextLength() / 2;
        // at the left end there is no room for a date
        if (x(at) < left + half) label.remove();
        else label.setAttribute('x', String(Math.min(width - half, x(at))));
      }
      if (!values.length) return;
      const points = values.map((own, at) => `${x(at).toFixed(1)},${y(own).toFixed(1)}`);
      if (touched !== null) plot.append(shape('line', { x1: x(shown), x2: x(shown), y1: TOP, y2: height - BELOW, class: 'cross' }));
      if (points.length > 1) plot.append(shape('polyline', { points: points.join(' '), class: 'line' }));
      plot.append(shape('circle', { cx: x(shown), cy: y(values[shown]!), r: 5, class: 'dot' }));
    };

    // the value that is nearest to the finger, until the finger leaves
    const touch = (event: PointerEvent): void => {
      const at = event.clientX - plot.getBoundingClientRect().left;
      const nearest = places.reduce((best, own, index) => (Math.abs(own - at) < Math.abs(places[best]! - at) ? index : best), 0);
      const count = Math.floor((monthsOf(place.status().ageInDays) - 1) / STEPS[chosen.period]) + 1;
      touched = Math.min(nearest, Math.max(0, count - 1));
      update();
    };
    plot.addEventListener('pointerdown', touch);
    plot.addEventListener('pointermove', (event) => touched !== null && touch(event));
    for (const name of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      plot.addEventListener(name, () => {
        if (touched === null) return;
        touched = null;
        update();
      });
    }

    body.append(
      chips(GRAPH_PAGE.kind, [GRAPH_TEXTS.slice(0, 4), GRAPH_TEXTS.slice(4, 8), GRAPH_TEXTS.slice(8, 10), GRAPH_TEXTS.slice(10, 13), GRAPH_TEXTS.slice(13)].map((group) => group.map((entry) => [GRAPH_TEXTS.indexOf(entry), entry[0]] as const)), chosen.graph, (graph) => {
        chosen.graph = graph;
        update();
      }),
      segments(GRAPH_PAGE.period, (['year', 'decade', 'century'] as const).map((period, at) => [period, `<b>${GRAPH_PAGE.periods[at]}</b>`] as const), chosen.period, (period) => {
        chosen.period = period;
        update();
      }),
      card,
      ends.body,
      note,
    );
    place.show(INFO_TITLES.graphs, body, { refresh: update, resized: update });
    update();
  },
};
