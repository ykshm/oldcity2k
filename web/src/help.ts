// The board that explains a tool or an ordinance: its numbers from the engine, and the
// lines of help-texts.ts or ordinance-texts.ts. The cards of the tools, the terrain editor
// and the page of the ordinances open it.
import { cardOf, SIGN } from './catalog';
import { button, element, money, write } from './dom';
import { Shape, type LandToolFacts, type Tool } from './engine';
import { LAND_HELP, TOOL_HELP } from './help-texts';
import { icon } from './icons';
import { ordinanceName } from './info-texts';
import { DENSITIES, LAND, LAND_TOOLS } from './land-texts';
import { FIRST_COST, ORDINANCE_HELP } from './ordinance-texts';
import { missingText, outputText, priceText } from './words';

export const HELP = {
  open: '説明',
  of: (name: string): string => `${name}の説明`,
  use: 'この道具を使う',
  cost: '費用',
  size: '大きさ',
  output: '最大出力',
  missing: '今は使えません',
  widths: '筆の幅',
  free: '無料',
  income: '年間の収入',
  spending: '年間の費用',
  now: '今',
  turned: (on: boolean): string => (on ? '入' : '切'),
};

/** The small sign that opens a board. It lies beside the button that it is about: a button holds no other button. */
export const helpSign = (name: string, open: () => void): HTMLButtonElement => button('corner', icon('about'), HELP.of(name), open);

export interface HelpBoard {
  title: string;
  /** What stays above the part that scrolls. */
  top: HTMLElement[];
  text: HTMLElement;
  foot?: HTMLElement;
}

function values(rows: [string, string][]): HTMLElement {
  const list = element('dl');
  for (const [label, value] of rows) list.append(element('div', '', `<dt>${label}</dt><dd>${value}</dd>`));
  return list;
}

const linesOf = (lines: string[] = []): HTMLElement => element('ul', '', lines.map((line) => `<li>${line}</li>`).join(''));

function sizeText({ shape, size }: Tool): string {
  const tiles = size === 1 ? '1マス' : `${size}×${size}マス`;
  return shape === Shape.point ? tiles : `${tiles}ごと`;
}

/** A tool of the city. `use` picks it. */
export function toolHelp(tool: Tool, use: () => void): HelpBoard {
  const { name } = cardOf(tool.tool);
  const rows: [string, string][] = [
    [HELP.cost, priceText(tool)],
    [HELP.size, sizeText(tool)],
  ];
  if (tool.output) rows.push([HELP.output, outputText(tool)]);
  const missing = tool.available || tool.tool === SIGN ? '' : missingText(tool, name).long;
  const top = [values(rows)];
  if (missing) top.unshift(element('p', 'help-missing', `<b>${HELP.missing}</b>${missing}`));
  const foot = button('primary', HELP.use, '', use);
  foot.disabled = missing !== '';
  return { title: name, top, text: linesOf(TOOL_HELP[tool.tool]), foot };
}

/** A tool of the terrain editor. It is chosen already, so there is no button to use it. */
export function landHelp({ tool, widestBrush, mostLevels, hasDensity }: LandToolFacts): HelpBoard {
  const rows: [string, string][] = [[HELP.cost, HELP.free]];
  if (widestBrush) rows.push([HELP.widths, `1〜${widestBrush}マス`]);
  if (mostLevels) rows.push([LAND.levels, `1〜${mostLevels}段`]);
  if (hasDensity) rows.push([LAND.density, `${DENSITIES[0]}〜${DENSITIES.at(-1)}%`]);
  return { title: LAND_TOOLS[tool]![0], top: [values(rows)], text: linesOf(LAND_HELP[tool]) };
}

/** An ordinance. `update` writes its numbers again: the months change them while the board is open. */
export function ordinanceHelp(ordinance: number): { board: HelpBoard; update(item: { enabled: boolean; yearly: number }): void } {
  const list = values([
    [ordinance < FIRST_COST ? HELP.income : HELP.spending, ''],
    [HELP.now, ''],
  ]);
  const [amount, now] = list.querySelectorAll('dd');
  return {
    board: { title: ordinanceName(ordinance), top: [list], text: linesOf(ORDINANCE_HELP[ordinance]) },
    update: ({ enabled, yearly }) => {
      write(amount!, money(Math.abs(yearly)));
      write(now!, HELP.turned(enabled));
    },
  };
}
