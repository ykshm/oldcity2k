// What the sheet shows: the cards of the tools, a choice, and a query.
import type { Card, Category } from './catalog';
import { button, element, money } from './dom';
import type { FacilityName, LandUse, Plan, Query, Stadium, Tool } from './engine';
import { helpSign } from './help';
import { TUNNEL } from './desk-texts';
import { mark } from './icons';
import { table } from './parts';
import { NAMES } from './texts';
import type { Pictures } from './pictures';
import { CHOICES, LAND_PAGE, missingText, outputText, priceText, queryRows } from './words';

/** A long name breaks only between its words: Safari does not know `word-break: auto-phrase`. */
const breakable = (name: string): string => name.replace(/発電所|淡水化施設|地下の|接続|打ち上げ型|上げる|下げる|出入口/g, '<wbr>$&');

function toolCard(card: Card, tool: Tool, chosen: boolean, pictures: Pictures, name: string | null, pick: (tool: Tool) => void, say: (text: string) => void): HTMLButtonElement {
  const missing = tool.available ? null : missingText(tool, card.name);
  const made = button(`tool${chosen ? ' on' : ''}${missing ? ' off' : ''}`, '', name ? card.name : '', () => (missing ? say(missing.long) : pick(tool)));
  made.dataset.tool = String(tool.tool);
  if (missing) made.setAttribute('aria-disabled', 'true');
  const [title, price] = [element('b', '', name ?? breakable(card.name)), element('small', '', missing?.short ?? priceText(tool))];
  if (tool.output) price.prepend(outputText(tool), element('br'));
  made.append(pictures.art(card, name ? 40 : 46));
  if (name) {
    const text = element('div');
    text.append(title, price);
    made.append(text);
  } else made.append(title, price);
  return made;
}

/** `explain` opens the board about a tool. Its sign lies over the corner of the card. */
export function toolCards(category: Category, tools: Tool[], chosen: Tool | null, pictures: Pictures, pick: (tool: Tool) => void, say: (text: string) => void, explain: (tool: Tool) => void): HTMLElement {
  const make = (card: Card, name: string | null): HTMLElement[] => {
    const tool = tools.find((known) => known.tool === card.tool);
    if (!tool) return [];
    const box = element('div', 'tool-box');
    const help = helpSign(card.name, () => explain(tool));
    help.dataset.help = String(tool.tool);
    box.append(toolCard(card, tool, chosen?.tool === tool.tool, pictures, name, pick, say), help);
    return [box];
  };
  const body = element('div', 'stack');

  for (const { name, icon: picture, note, tools: cards } of category.groups) {
    if (picture) {
      const row = element('div', 'zone-row', `<div>${mark(picture, 26)}<span>${name}</span></div>`);
      const port = picture === 'anchor';
      row.append(...cards.flatMap((card, at) => make(card, port ? ['海の港', '空港'][at]! : ['低密度', '高密度'][at]!)));
      body.append(row);
    } else {
      const grid = element('div', 'cards');
      grid.append(...cards.flatMap((card) => make(card, null)));
      body.append(element('h3', '', note ? `${name}(${note})` : name), grid);
    }
  }
  return body;
}

/** The answers to a question of a plan, with their costs. */
export function choiceList(plan: Plan, funds: number, answer: (value: number) => void): { title: string; body: HTMLElement } {
  const choice = CHOICES[plan.question]!;
  const body = element('div', 'stack');
  body.append(element('p', 'note', choice.note));

  for (const option of plan.options) {
    const short = option.cost > funds;
    const row = button(
      'choice',
      `<span><b>${choice.name(option.answer)}</b><small>${short ? '資金が足りません' : choice.detail(option.answer)}</small></span><output>${money(option.cost)}</output>`,
      '',
      () => answer(option.answer),
    );
    row.disabled = short;
    row.dataset.answer = String(option.answer);
    body.append(row);
  }
  return { title: choice.title, body };
}

/** A tunnel goes on to the other side of the hill: show how far, before it is dug. */
export function tunnelBody(plan: Plan, dig: () => void, leave: () => void): { body: HTMLElement; foot: HTMLElement } {
  const body = element('div', 'stack');
  body.append(element('p', 'question', TUNNEL.question(plan.tiles.length)), element('dl', 'facts', `<dt>${TUNNEL.cost}</dt><dd>${money(plan.cost)}</dd><dt>${TUNNEL.rest}</dt><dd>${money(plan.funds - plan.cost)}</dd>`));
  const foot = element('div', 'pair');
  foot.append(button('ghost', TUNNEL.leave, '', leave), button('primary', TUNNEL.dig, '', dig));
  return { body, foot };
}

/** The rows of the name and the team of a facility, and the rest of the query. */
function allRows(query: Query, name: FacilityName | null, stadium: Stadium | null): [string, string][] {
  const rows = queryRows(query);
  if (stadium?.waits) rows.splice(0, rows.length, ...rows.filter(([label]) => label !== NAMES.sport));
  const team = stadium && !stadium.waits ? stadium.teams[query.stat2]?.name : '';
  if (team) rows.unshift([NAMES.teamOf, team]);
  if (name) rows.unshift([NAMES.name, name.text || '—']);
  return rows;
}

export function queryBody(query: Query, pictures: Pictures, name: FacilityName | null = null, stadium: Stadium | null = null): HTMLElement {
  const { building, ground, zone } = query;
  // a tile of land shows its zone; the numbers of the ground sprites are in the painter
  const sprite = building > 0 ? 1000 + building : ground === 1 ? (zone > 0 ? 1290 + zone : 1256) : 1270;
  const body = element('div', 'query', '<div class="query-art"></div>');
  body.firstElementChild!.append(pictures.picture(sprite, 84));
  const list = element('dl');
  for (const [label, value] of allRows(query, name, stadium)) {
    const shown = element('dd');
    // the player wrote some of them: they are no HTML
    shown.textContent = value;
    list.append(element('dt', '', label), shown);
  }
  body.append(list);
  return body;
}

/** What the city hall knows: how the city uses its land. */
export function landUseBody(uses: LandUse[]): HTMLElement {
  const body = element('div', 'stack');
  const rows = uses.map(({ tiles, percent }, at) => [LAND_PAGE.uses[at]!, tiles.toLocaleString('en-US'), `${percent}%`]);
  body.append(table([...LAND_PAGE.heads], rows), element('p', 'note', LAND_PAGE.note));
  return body;
}
