// 道具のカードを並べる部品(案1と案2で使う)
import { h, btn, toolArt, nameOf, costOf, pickTool, closeSheet } from './ui.js';
import { app } from './app.js';
import { icon } from './icons.js';
import { groupOf, TOOL } from './catalog.js';

export function card(t) {
  return btn(`tool${app.tool === t ? ' on' : ''}${t.kind === 'none' ? ' off' : ''}`, `<span class="tool-art">${toolArt(t, 46)}</span><b>${nameOf(t)}</b><small>${costOf(t)}</small>`, '', () => { closeSheet(); pickTool(t.id); });
}
// 区画は「種類」と「低密度、高密度」の表にして、1画面に収める
function zoneRows() {
  const el = h('div', 'zone-rows');
  for (const [gid, short] of [['residential', ['低密度', '高密度']], ['commercial', ['低密度', '高密度']], ['industrial', ['低密度', '高密度']], ['ports', ['海の港', '空港']]]) {
    const g = groupOf(gid), row = h('div', 'zone-row', `<div>${icon(g.icon, 26)}<span>${g.name}</span></div>`);
    row.append(...g.tools.map((t, i) => { const b = card(t); b.setAttribute('aria-label', t.name); b.innerHTML = `<span class="tool-art">${toolArt(t, 40)}</span><div><b>${short[i]}</b><small>${costOf(t)}</small></div>`; return b; }));
    el.append(row);
  }
  return el;
}
export function cardsOf(category) {
  if (category.id === 'zone') return zoneRows();
  const el = h('div', 'stack');
  for (const gid of category.groups) {
    const g = groupOf(gid), grid = h('div', 'tools');
    grid.append(...g.tools.map(card));
    el.append(h('h3', '', g.name), grid);
  }
  return el;
}
export function recentRow() {
  const grid = h('div', 'tools');
  grid.append(...app.recent.map((id) => card(TOOL[id])));
  return grid;
}
