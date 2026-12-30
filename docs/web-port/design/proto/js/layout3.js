// 案3 原作に近い並び
import { app, on, emit, money } from './app.js';
import { h, btn, toolArt, nameOf, costOf, pickTool, openSheet, closeSheet, sheetOpen, toolDock, speedControl, samplePill, demand, dateText } from './ui.js';
import { icon } from './icons.js';
import { GROUPS, INFOS, TOOL } from './catalog.js';
import { openInfo, population } from './panels.js';
import { stepZoom } from './view.js';

export function mount(root) {
  const top = h('header', 'l3-top');
  const list = h('div', 'l3-menu'); list.hidden = true;
  list.append(...INFOS.map((i) => btn('', `${icon(i.icon, 22)}<span>${i.name}</span>`, '', () => { list.hidden = true; openInfo(i.id); })));
  const menu = btn('l3-menu-btn', `${icon('menu', 22)}<span>メニュー</span>`, '', () => { list.hidden = !list.hidden; shut(); closeSheet(); });
  const title = h('b', 'l3-title', '川辺の街');
  const line = h('div', 'l3-line');
  const head = h('div', 'l3-head'); head.append(menu, title, speedControl('below'));
  top.append(head, line);
  on('status', () => { line.innerHTML = `<b>${money(app.funds)}</b><span>${dateText()}</span><span>人口 ${population}</span>${demand()}`; });

  // 道具の列。押すと、そのまとまりで最後に使った道具になる。もう一度押すか長押しで横に広がる
  const strip = h('nav', 'l3-strip', '', { 'aria-label': '道具' }), fly = h('div', 'l3-fly'); fly.hidden = true;
  let open = null;
  const shut = () => { fly.hidden = true; open = null; mark(); };
  const expand = (g, b) => {
    open = g; list.hidden = true; closeSheet();
    const grid = h('div', 'l3-fly-list');
    grid.append(...g.tools.map((t) => btn(`${app.tool === t ? 'on' : ''}${t.kind === 'none' ? ' off' : ''}`, `<span class="tool-art">${toolArt(t, 36)}</span><b>${nameOf(t)}</b><small>${costOf(t)}</small>`, '', () => { pickTool(t.id); shut(); })));
    fly.replaceChildren(h('h3', '', g.name), grid); fly.hidden = false;
    const r = b.getBoundingClientRect(), box = root.getBoundingClientRect(), low = strip.getBoundingClientRect().bottom - box.top;
    fly.style.top = '0'; const hgt = fly.offsetHeight;
    fly.style.top = `${Math.max(top.offsetHeight + 6, Math.min(r.top - box.top, low - hgt))}px`;
    mark();
  };
  const buttons = GROUPS.map((g) => {
    const many = g.tools.length > 1;
    let timer = 0, long = false;
    const b = btn(`l3-btn${many ? ' many' : ''}`, `${icon(g.icon, 24)}<span>${g.short}</span>`, '', () => {
      if (long) { long = false; return; }
      if (open === g) { shut(); return; }
      if (many && app.tool?.group === g) { expand(g, b); return; }
      shut(); list.hidden = true; closeSheet(); pickTool(app.lastOf[g.id] || g.tools[0].id);
    });
    b.addEventListener('pointerdown', () => { long = false; if (many) timer = setTimeout(() => { long = true; expand(g, b); }, 320); });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => clearTimeout(timer));
    b.dataset.group = g.id; return b;
  });
  const mark = () => buttons.forEach((b, i) => { b.classList.toggle('on', app.tool?.group === GROUPS[i]); b.classList.toggle('open', open === GROUPS[i]); });
  strip.append(...buttons, btn('l3-btn', `${icon('plus', 24)}<span>拡大</span>`, '', () => stepZoom(1)), btn('l3-btn', `${icon('minus', 24)}<span>縮小</span>`, '', () => stepZoom(-1)));
  const low = h('div', 'l3-low'); low.append(toolDock());
  const place = () => { root.dataset.side = app.side; emit('inset'); };
  on('side', place); on('tool', mark); on('maptouch', () => { shut(); list.hidden = true; }); on('sheet', () => { if (sheetOpen()) { fly.hidden = true; open = null; mark(); } });
  root.append(strip, top, list, samplePill(), fly, low); root.dataset.side = app.side;
  return { top, bottom: low, strip, start: TOOL.road, openSheet };
}
