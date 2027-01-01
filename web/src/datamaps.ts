// The page of the data maps: the whole city as a small picture, in the same
// position as the map above it. docs/web-port/stage4.md lists the colors.
import { element } from './dom';
import { DataMap, type Engine, type Place } from './engine';
import { INFO_TITLES, MAP_GROUPS, MAP_PAGE } from './info-texts';
import type { InfoPage } from './info';
import { chips } from './parts';

const LAND = '#ECEAE2';
const WATER = '#C3D9E6';
const INK = '#2B3947';
/** A tile that lacks something, and one that has it. */
const [WITHOUT, WITH] = ['#E0661B', '#2A66B8'];
/** The levels 1 to 15 in five steps. More of these is bad. */
const BAD = ['#F2A65A', '#E07B28', '#BB5510', '#8C3A08', '#5C2304'];
/** The same for the other values. */
const PLAIN = ['#84B1EA', '#5189D6', '#2A66B8', '#0F458C', '#072B5C'];
const LEVELS_IN_STEP = 3;
const ZONES = ['#93D0A4', '#1B8F43', '#9DBBF0', '#1F5FD0', '#F6D28A', '#E39A00', '#C2337F', INK, '#12A5C9'];
/** Of the structures: the value of the lowest land, and its colors from low to high. */
const LOWEST = 16;
const HEIGHTS = 32;
const [LOW_LAND, HIGH_LAND] = ['#E9E3CF', '#A08B5F'];
const [TREES, BUILT, RUBBLE] = ['#5E9E62', '#4A5663', '#B3421A'];
const QUIET = '#A9B3BB';
/** Half the width of a tile and half its height, in large pixels. */
const [HALF_WIDTH, HALF_HEIGHT] = [16, 8];
/** The picture is at most this part of the height of the window wide, so that a low one still shows the buttons. */
const MOST_WIDTH = 0.5;
const MOST_DENSITY = 3;
/** So many pixels may stay free so that each tile has whole ones. */
const WASTE = 16;

type Swatch = [color: string, name: string];
interface Look {
  /** The color of each value. Without one the tile shows land or water. */
  colors: Record<number, string>;
  legend: Swatch[];
  /** The colors from one end to the other. */
  scale?: { ends: readonly [string, string]; steps: string[] };
}

const mix = (from: string, to: string, part: number): string => {
  const [a, b] = [from, to].map((color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)));
  return `#${a!.map((value, at) => Math.round(value + (b![at]! - value) * part).toString(16).padStart(2, '0')).join('')}`;
};
const height = (altitude: number): string => mix(LOW_LAND, HIGH_LAND, altitude / (HEIGHTS - 1));
const water: Swatch = [WATER, MAP_PAGE.water];

function marks(color: string, name: string): Look {
  return { colors: { 1: color }, legend: [[color, name], water] };
}
function levels(steps: string[], ends: readonly [string, string]): Look {
  const colors = Object.fromEntries(Array.from({ length: 15 }, (_, at) => [at + 1, steps[Math.floor(at / LEVELS_IN_STEP)]!]));
  // the lowest level has the color of the land
  return { colors, legend: [water], scale: { ends, steps: [LAND, ...steps] } };
}
function supply([missing, reached, line]: readonly [string, string, string]): Look {
  return { colors: { 1: WITHOUT, 2: WITH, 3: INK }, legend: [[WITHOUT, missing], [WITH, reached], [INK, line], water] };
}
const nameOf = (kind: number): string => MAP_GROUPS.flat().find(([own]) => own === kind)![1];

function lookOf(kind: DataMap): Look {
  switch (kind) {
    case DataMap.structures:
      return {
        colors: { 1: WATER, 2: RUBBLE, 3: TREES, 4: BUILT, ...Object.fromEntries(Array.from({ length: HEIGHTS }, (_, at) => [LOWEST + at, height(at)])) },
        legend: [[BUILT, MAP_PAGE.built], [TREES, MAP_PAGE.trees], [RUBBLE, MAP_PAGE.rubble], water],
        scale: { ends: [MAP_PAGE.low, MAP_PAGE.high], steps: [0, 0.25, 0.5, 0.75, 1].map((part) => height(part * (HEIGHTS - 1))) },
      };
    case DataMap.zones:
      return { colors: Object.fromEntries(ZONES.map((color, at) => [at + 1, color])), legend: [...ZONES.map((color, at): Swatch => [color, MAP_PAGE.zones[at]!]), water] };
    case DataMap.traffic: {
      const look = levels(BAD, MAP_PAGE.few);
      return { colors: { ...look.colors, 16: QUIET }, legend: [[QUIET, MAP_PAGE.quiet], water], scale: { ends: MAP_PAGE.few, steps: BAD } };
    }
    case DataMap.power:
      return supply(MAP_PAGE.power);
    case DataMap.water:
      return supply(MAP_PAGE.pipes);
    case DataMap.growth:
      return { colors: { 1: WITHOUT, 2: WITH }, legend: [[WITH, MAP_PAGE.growth[1]], [WITHOUT, MAP_PAGE.growth[0]], [LAND, MAP_PAGE.steady], water] };
    case DataMap.crime:
    case DataMap.pollution:
      return levels(BAD, MAP_PAGE.few);
    case DataMap.density:
      return levels(PLAIN, MAP_PAGE.few);
    case DataMap.policePower:
    case DataMap.firePower:
      return levels(PLAIN, MAP_PAGE.weak);
    case DataMap.landValue:
      return levels(PLAIN, MAP_PAGE.cheap);
    case DataMap.roads:
    case DataMap.rails:
      return marks(INK, nameOf(kind));
    default:
      return marks(WITH, nameOf(kind));
  }
}

/** A color as the four bytes of a picture. */
const bytes = (color: string): number => {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number];
  return new Uint32Array(new Uint8Array([red, green, blue, 255]).buffer)[0]!;
};

/** Draw a map over the whole canvas. A row of the data runs down to the left, as on the large map. */
function paint(canvas: HTMLCanvasElement, flat: HTMLCanvasElement, engine: Engine, kind: DataMap, { colors }: Look): void {
  const edge = flat.width;
  const values = engine.dataMap(kind);
  const ground = kind === DataMap.structures ? values : engine.dataMap(DataMap.structures);
  const [land, wet] = [bytes(LAND), bytes(WATER)];
  const table = new Uint32Array(256);
  for (const [value, color] of Object.entries(colors)) table[Number(value)] = bytes(color);
  const pixels = new Uint32Array(edge * edge);
  for (let x = 0; x < edge; x++) {
    for (let y = 0; y < edge; y++) {
      const at = x * edge + y;
      pixels[y * edge + x] = table[values[at]!] || (ground[at] === 1 ? wet : land);
    }
  }
  flat.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), edge, edge), 0, 0);

  const context = canvas.getContext('2d')!;
  const half = canvas.width / edge / 2;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = false;
  context.setTransform(half, half / 2, -half, half / 2, canvas.width / 2, 0);
  context.drawImage(flat, 0, 0);
}

function legendOf({ legend, scale }: Look): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (scale) {
    const bar = element('div', 'scale');
    const [low, high] = scale.ends.map((name) => element('span', '', name)) as [HTMLElement, HTMLElement];
    const steps = element('span', 'scale-steps');
    for (const color of scale.steps) {
      const step = element('i');
      step.style.background = color;
      steps.append(step);
    }
    bar.append(low, steps, high);
    parts.push(bar);
  }
  for (const [color, name] of legend) {
    const entry = element('span', 'swatch', `<i></i>${name}`);
    entry.querySelector('i')!.style.background = color;
    parts.push(entry);
  }
  return parts;
}

/** The map that the player looked at last. */
let chosen: DataMap = DataMap.structures;

export const mapsPage: InfoPage = {
  id: 'maps',
  title: INFO_TITLES.maps,
  icon: 'map',
  open: (place) => {
    const { engine } = place;
    const { edge } = place.status();
    const body = element('div', 'stack maps');
    const picture = element('div', 'whole-map');
    const canvas = element('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', MAP_PAGE.picture);
    const frame = element('i', 'seen');
    picture.append(canvas, frame);
    const legend = element('div', 'legend');
    const flat = element('canvas');
    flat.width = flat.height = edge;

    const draw = (): void => paint(canvas, flat, engine, chosen, lookOf(chosen));
    const density = Math.min(window.devicePixelRatio || 1, MOST_DENSITY);
    /** The player can make the window larger: the picture fills the room in it. */
    const fit = (): void => {
      const room = place.room(picture);
      if (!room) return draw();
      const whole = edge * 2;
      let width = Math.max(whole / density, Math.min(room.width, room.height * 2)) * density;
      // whole pixels for each tile, if that is near
      if (width % whole < WASTE * density) width -= width % whole;
      canvas.width = Math.ceil(width / whole) * whole;
      canvas.height = canvas.width / 2;
      canvas.style.width = `${width / density}px`;
      known = '';
      draw();
      follow();
    };
    const choose = (kind: DataMap): void => {
      chosen = kind;
      legend.replaceChildren(...legendOf(lookOf(kind)));
      fit();
    };
    const kinds = chips(MAP_PAGE.kind, MAP_GROUPS, chosen as number, (kind) => choose(kind as DataMap));
    body.append(picture, kinds, legend);

    // ---- the frame around what the large map shows ----

    /** From the flat city to the hills of the large map: they lift a tile. */
    let lift: Place | null = null;
    let known = '';
    const follow = (): void => {
      const view = place.view();
      const key = [view.x, view.y, view.width, view.height].join();
      if (key === known) return;
      known = key;
      const tile = engine.tileAt(view.x, view.y) ?? (lift ? null : engine.cityCenter());
      if (tile) {
        const corners = engine.tileCorners(tile.x, tile.y);
        lift = {
          x: corners[0]![0] - (tile.x - tile.y) * HALF_WIDTH,
          y: corners.reduce((sum, corner) => sum + corner[1] / 4, 0) - (tile.x + tile.y + 1) * HALF_HEIGHT,
        };
      }
      const [width, height] = [canvas.clientWidth, canvas.clientHeight];
      const scale = width / (edge * HALF_WIDTH * 2);
      const [middleX, middleY] = [(view.x - lift!.x) * scale + width / 2, (view.y - lift!.y) * scale];
      const limit = (value: number, most: number): number => Math.min(most, Math.max(0, value));
      const [left, right] = [-1, 1].map((side) => limit(middleX + (side * view.width * scale) / 2, width)) as [number, number];
      const [top, bottom] = [-1, 1].map((side) => limit(middleY + (side * view.height * scale) / 2, height)) as [number, number];
      frame.style.transform = `translate(${left.toFixed(2)}px, ${top.toFixed(2)}px)`;
      frame.style.width = `${(right - left).toFixed(2)}px`;
      frame.style.height = `${(bottom - top).toFixed(2)}px`;
    };

    // ---- a finger on the small map ----

    const go = (event: PointerEvent): void => {
      const box = canvas.getBoundingClientRect();
      const difference = ((event.clientX - box.left) / box.width) * edge * 2 - edge;
      const sum = ((event.clientY - box.top) / box.height) * edge * 2;
      const tile = (value: number): number => Math.min(edge - 1, Math.max(0, Math.floor(value / 2)));
      place.move(tile(sum + difference), tile(sum - difference));
    };
    let held = -1;
    canvas.addEventListener('pointerdown', (event) => {
      if (held >= 0) return;
      held = event.pointerId;
      canvas.setPointerCapture(held);
      go(event);
    });
    canvas.addEventListener('pointermove', (event) => event.pointerId === held && go(event));
    for (const name of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(name, (event) => event.pointerId === held && (held = -1));

    legend.replaceChildren(...legendOf(lookOf(chosen)));
    // the sheet takes its height from the picture, so that comes first
    const room = Math.min(document.querySelector('#sheet-body')!.clientWidth - 32, window.innerHeight * MOST_WIDTH);
    // whole pixels for each tile
    canvas.width = Math.max(1, Math.floor((room * density) / (edge * 2))) * edge * 2;
    canvas.height = canvas.width / 2;
    canvas.style.width = `${canvas.width / density}px`;
    draw();
    place.show(INFO_TITLES.maps, body, { beside: true, refresh: draw, tick: follow, resized: fit });
    if (place.room(picture)) fit();
    else follow();
  },
};
