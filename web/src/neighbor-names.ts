// The names of the neighbor cities, from `NAMES` and `name_of` in
// game/src/model/city/neighbors.gd of the upstream game (Reticulating Splines).
import type { ConnectionSign } from './engine';

const NAMES = [
  'Oak Creek', 'Denmont', 'Fort Verdegris', 'Schwinton', 'Mill Valley', 'Petaluma',
  'PortVille', 'Ashland', 'Eubancs', 'Aurac', 'Tent Pegs', 'Cherryton',
  'Blake', 'Pioneers', 'Fortune', 'Phippsville', 'Jeromi', 'Harpersville',
  'Washers Grove', 'Stars County', 'Villa', 'Serviland', 'Newton', 'Avon',
  'Dexter', 'Sinistrel', 'Jenna', 'Yestonia', 'New Boots', 'Hoek Creek',
  'Stimpleton', 'Little Rouge', 'Krighton', 'Cats Corner', 'Rimmer', 'Lister',
];
const OCEAN = '海';
/** A sign shows at most this many letters of the name. */
const SIGN_LETTERS = 20;

/** The name for a number of the engine: 0 is the ocean, and one beside the table shows its number. */
export function neighborName(number: number): string {
  // the file keeps 16 bits with a sign
  const index = number > 0x7fff ? number - 0x10000 : number;
  return index === 0 ? OCEAN : (NAMES[index - 1] ?? `City ${index}`);
}

/** The text of a sign at a connection. */
export const connectionText = ({ name, digit }: ConnectionSign): string => `${neighborName(name).slice(0, SIGN_LETTERS)} ${digit}`;
