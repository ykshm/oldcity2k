// The page that explains a tool: its picture, its numbers from the engine, and the lines
// of help-texts.ts. The sheet of the tools and the terrain editor show it.
import { cardOf, SIGN, type Card } from './catalog';
import { button, element } from './dom';
import { Shape, type LandToolFacts, type Tool } from './engine';
import { LAND_HELP, TOOL_HELP } from './help-texts';
import { icon } from './icons';
import { DENSITIES, LAND, LAND_TOOLS } from './land-texts';
import type { Pictures } from './pictures';
import { missingText, outputText, priceText } from './words';

export const HELP = {
  open: '説明',
  use: 'この道具を使う',
  cost: '費用',
  size: '大きさ',
  output: '最大出力',
  missing: '今は使えません',
  widths: '筆の幅',
  free: '無料',
};

export interface HelpPage {
  title: string;
  body: HTMLElement;
  foot: HTMLElement;
}

export const helpButton = (run: (event: MouseEvent) => void): HTMLButtonElement => button('help', icon('about', 22), HELP.open, run);

function page(title: string, art: HTMLElement, rows: [string, string][], missing: string, lines: string[], use: () => void): HelpPage {
  const body = element('div', 'stack');
  const top = element('div', 'query', '<div class="query-art"></div>');
  top.firstElementChild!.append(art);
  const list = element('dl');
  for (const [label, value] of rows) list.append(element('dt', '', label), element('dd', '', value));
  top.append(list);
  body.append(top);
  if (missing) body.append(element('p', 'help-missing', `<b>${HELP.missing}</b>${missing}`));
  body.append(element('ul', 'help-lines', lines.map((line) => `<li>${line}</li>`).join('')));

  const foot = element('div', 'pair one');
  const made = button('primary', HELP.use, '', use);
  made.disabled = missing !== '';
  foot.append(made);
  return { title, body, foot };
}

function sizeText({ shape, size }: Tool): string {
  const tiles = size === 1 ? '1マス' : `${size}×${size}マス`;
  return shape === Shape.point ? tiles : `${tiles}ごと`;
}

/** A tool of the city. */
export function toolHelp(tool: Tool, pictures: Pictures, use: () => void): HelpPage {
  const card: Card = cardOf(tool.tool);
  const rows: [string, string][] = [
    [HELP.cost, priceText(tool)],
    [HELP.size, sizeText(tool)],
  ];
  if (tool.output) rows.push([HELP.output, outputText(tool)]);
  const missing = tool.available || tool.tool === SIGN ? '' : missingText(tool, card.name).long;
  return page(card.name, pictures.art(card, 84), rows, missing, TOOL_HELP[tool.tool] ?? [], use);
}

/** A tool of the terrain editor. */
export function landHelp({ tool, widestBrush, mostLevels, hasDensity }: LandToolFacts, use: () => void): HelpPage {
  const [name, picture] = LAND_TOOLS[tool]!;
  const rows: [string, string][] = [[HELP.cost, HELP.free]];
  if (widestBrush) rows.push([HELP.widths, `1〜${widestBrush}マス`]);
  if (mostLevels) rows.push([LAND.levels, `1〜${mostLevels}段`]);
  if (hasDensity) rows.push([LAND.density, `${DENSITIES[0]}〜${DENSITIES.at(-1)}%`]);
  return page(name, element('span', 'tool-art', icon(picture, 59)), rows, '', LAND_HELP[tool] ?? [], use);
}
