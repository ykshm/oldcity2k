// 案2 地図を最大にする
import { app, on, money } from './app.js';
import { h, btn, openSheet, closeSheet, sheetOpen, toolDock, speedControl, samplePill, demand, dateText } from './ui.js';
import { icon } from './icons.js';
import { CATEGORIES, INFOS, TOOL, groupOf } from './catalog.js';
import { cardsOf, recentRow } from './toolbox.js';
import { openInfo, population } from './panels.js';

export function mount(root) {
  const card = btn('l2-status glass', '', '予算を開く', () => info('budget'));
  on('status', () => { card.innerHTML = `<b>${money(app.funds)}</b><span>${dateText()} 人口 ${population}</span>${demand()}`; });

  // 情報は、下の取っ手を引き上げて出す。上の列で画面を切り替える
  let lastInfo = 'budget';
  const info = (id, from) => {
    lastInfo = id; openInfo(id, from ? { from } : {});
    const el = document.querySelector('#hud > .sheet:last-of-type'), tabs = h('div', 'tabs');
    tabs.append(...INFOS.map((i) => { const b = btn(i.id === id ? 'on' : '', i.name, '', () => { const keep = tabs.scrollLeft; info(i.id, 'tab'); document.querySelector('.sheet .tabs').scrollLeft = keep; }); return b; }));
    el.querySelector('.sheet-head').after(tabs);
  };
  const pull = btn('l2-pull glass', `${icon('up', 20)}<span>情報</span>`, '情報を引き上げる', () => info(lastInfo));
  let y0 = null;
  pull.addEventListener('pointerdown', (e) => { y0 = e.clientY; pull.setPointerCapture(e.pointerId); });
  pull.addEventListener('pointermove', (e) => { if (y0 !== null && y0 - e.clientY > 24) { y0 = null; info(lastInfo); } });
  for (const n of ['pointerup', 'pointercancel']) pull.addEventListener(n, () => { y0 = null; });

  // 道具は右下のボタン1つから。最近使った4つを一番上に置く
  let cat = CATEGORIES[1];
  const toolSheet = (from) => {
    const body = h('div', 'stack'), tabs = h('div', 'seg cats');
    tabs.append(...CATEGORIES.map((c) => btn(c === cat ? 'on' : '', `${icon(c.icon, 22)}<span>${c.name}</span>`, '', () => { cat = c; toolSheet('tab'); })));
    body.append(cardsOf(cat));
    const el = openSheet({ key: 'tools', title: '道具', body, tall: true, from });
    const pinned = h('div', 'pinned'); pinned.append(h('h3', '', '最近使った道具'), recentRow(), tabs);
    el.querySelector('.sheet-head').after(pinned);
  };
  const fab = btn('l2-fab', '', '道具を開く', () => { if (sheetOpen() === 'tools') { closeSheet(); return; } if (app.tool) cat = CATEGORIES.find((c) => c.groups.includes(app.tool.group.id)) || cat; toolSheet(); });
  const paint = () => { fab.innerHTML = `${icon('build', 28)}<span>道具</span>`; fab.classList.toggle('on', !!app.tool); };
  on('tool', paint); paint();
  const row = h('div', 'l2-row'); const speed = speedControl('above'); speed.classList.add('glass');
  row.append(speed, pull, fab);
  const low = h('div', 'l2-low'); low.append(toolDock(true), row);
  root.append(card, samplePill(), low);
  return { top: card, bottom: low, start: TOOL.road, groupOf };
}
