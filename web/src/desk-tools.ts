// The fifteen categories in the left column of the screen for a mouse, in the order of the
// desktop version, and the tool that makes what stands on a tile.
import { CATEGORIES, SIGN, UNITS, type Card, type Group } from './catalog';
import { GROUP_NAMES } from './desk-texts';
import type { Query } from './engine';

export interface DeskGroup {
  /** The name on the button, and the whole one. */
  name: string;
  long: string;
  icon: NonNullable<Group['icon']>;
  tools: Card[];
}

const ORDER: [string, DeskGroup['icon']][] = [
  ['撤去', 'dozer'],
  ['自然', 'tree'],
  ['出動', 'shield'],
  ['電気', 'bolt'],
  ['水道', 'water'],
  ['特別', 'star'],
  ['道路', 'road'],
  ['鉄道', 'subway'],
  ['港', 'anchor'],
  ['住宅', 'zoneR'],
  ['商業', 'zoneC'],
  ['工業', 'zoneI'],
  ['教育', 'school'],
  ['公共', 'civic'],
  ['公園', 'forest'],
];
const all = CATEGORIES.flatMap(({ groups }) => groups);
export const GROUPS: DeskGroup[] = ORDER.map(([name, icon]) => {
  const long = GROUP_NAMES[name] ?? name;
  return { name, long, icon, tools: all.find((group) => group.name === long)?.tools ?? UNITS };
});
export const groupOf = (tool: number): DeskGroup | undefined => GROUPS.find(({ tools }) => tools.some((card) => card.tool === tool));

/** The tools of what has many forms, up to a building number that is not included: `NAMES_BELOW` in words.ts. */
const FORMS: [number, number | null][] = [
  [6, null],
  [13, 12],
  [14, 168],
  [29, 36],
  [44, 72],
  [63, 84],
  [67, 74],
  [69, 72],
  [71, 84],
  [73, 84],
  [81, 73],
  [90, 72],
  [92, 84],
  [93, 36],
  [97, 75],
  [108, 73],
  [112, 88],
];
/** By the zone of a tile. The player builds no military base. */
const ZONES = [null, 108, 109, 120, 121, 132, 133, null, 97, 96];
/** The first number of the sprites of the buildings. */
const SPRITES = 1000;

/** The tool that makes what is on a tile, or null. */
export function sameTool({ building, zone, ground, undergroundTile }: Query, underground: boolean): number | null {
  if (underground) return undergroundTile === 35 ? 87 : undergroundTile > 15 && undergroundTile < 33 ? 48 : undergroundTile > 0 && undergroundTile < 16 ? 85 : null;
  if (building === 0) return ZONES[zone] ?? (ground === 2 ? 13 : null);
  for (const [end, tool] of FORMS) if (building < end) return tool;
  const own = all.flatMap(({ tools }) => tools).find(({ tool, art }) => tool !== SIGN && art === SPRITES + building);
  return own?.tool ?? (building === 199 ? 39 : (ZONES[zone] ?? null));
}
