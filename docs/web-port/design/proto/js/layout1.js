// 案1 下の道具バー
import { app, on, money } from './app.js';
import { h, btn, openSheet, closeSheet, sheetOpen, toolDock, speedControl, samplePill, demand, dateText } from './ui.js';
import { icon } from './icons.js';
import { CATEGORIES, TOOL } from './catalog.js';
import { cardsOf } from './toolbox.js';
import { infoGrid, openInfo, population } from './panels.js';
import { zoomPair } from './shared.js';

export function mount(root) {
  const top = h('header', 'l1-top');
  const funds = btn('l1-funds', '', '予算を開く', () => openInfo('budget'));
  const rest = btn('l1-meta', '', '人口を開く', () => openInfo('population'));
  top.append(funds, rest, h('span', 'l1-rci', demand()), speedControl('below'));
  const bar = h('nav', 'l1-bar');
  const low = h('div', 'l1-low');
  const infoSheet = () => openSheet({ key: 'cat:info', title: '情報', body: infoGrid((id) => openInfo(id, { back: infoSheet })) });
  const tabs = [...CATEGORIES, { id: 'info', name: '情報', icon: 'info' }].map((c) => {
    const b = btn('l1-tab', `${icon(c.icon, 26)}<span>${c.name}</span>`, '', () => {
      if (sheetOpen() === `cat:${c.id}`) { closeSheet(); return; }
      if (c.id === 'info') infoSheet(); else openSheet({ key: `cat:${c.id}`, title: c.name, body: cardsOf(c) });
    });
    b.dataset.cat = c.id; return b;
  });
  const mark = () => tabs.forEach((b, i) => {
    const open = sheetOpen() === `cat:${b.dataset.cat}` || (b.dataset.cat === 'info' && !!sheetOpen()?.startsWith('info:'));
    b.classList.toggle('open', open);
    b.classList.toggle('on', !!app.tool && !!CATEGORIES[i]?.groups.includes(app.tool.group.id));
  });
  on('sheet', mark); on('tool', mark);
  on('status', () => { funds.innerHTML = `<b>${money(app.funds)}</b>`; rest.innerHTML = `<span>${dateText()}</span><span>人口 ${population}</span>`; });
  bar.append(...tabs);
  low.append(toolDock(), bar);
  root.append(top, samplePill(), zoomPair(), low);
  return { top, bottom: low, start: TOOL.road };
}
