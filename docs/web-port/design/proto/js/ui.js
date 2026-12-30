// 3つの案が共有する部品: シート、道具の札、予定の帯、速度、見本の切り替え
import { app, on, emit, save, money } from './app.js';
import { icon } from './icons.js';
import { srcOf } from './sprites.js';
import { SPEEDS, TOOL } from './catalog.js';
import { canUndo, undo, reset } from './world.js';
import * as build from './build.js';
import { redraw } from './view.js';

export function h(tag, cls = '', html = '', attrs = {}) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (tag === 'button') el.type = 'button';
  return el;
}
export function btn(cls, html, label, fn) {
  const b = h('button', cls, html, label ? { 'aria-label': label } : {});
  b.addEventListener('click', fn);
  return b;
}
// 札と帯のボタンは、click を待たずに指を離した時に動かす。
// 長めに押したときなどに、ブラウザーが click を出さないことがあるため。
function firm(cls, html, label, fn) {
  const b = btn(cls, html, label, (e) => { if (e.detail === 0) fn(); }); // キーボードからの操作
  let id = null;
  b.addEventListener('pointerdown', (e) => { id = e.pointerId; });
  b.addEventListener('pointerup', (e) => {
    const r = b.getBoundingClientRect(), hit = id === e.pointerId && !b.disabled;
    id = null;
    if (hit && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) fn();
  });
  return b;
}
export const toolArt = (t, size = 40) => (t.img ? `<img class="art${t.size === 1 && t.kind !== 'none' ? ' flat' : ''}" src="${srcOf(t.img)}" alt="" draggable="false" style="--a:${size}px">` : icon(t.icon, Math.round(size * 0.7)));
// 長い名前は、意味の切れ目でだけ改行できるようにする(Safari は word-break: auto-phrase に対応していない)
export const nameOf = (t) => t.name.replace(/発電所|淡水化施設|地下の|接続|取り消し/g, '<wbr>$&');
export const costOf = (t) => (t.cost === 0 ? '無料' : t.kind === 'point' || t.kind === 'none' ? money(t.cost) : `${money(t.cost)}/マス`);

export function pickTool(id) {
  const tool = id ? TOOL[id] : null;
  build.cancel(); app.tool = tool; app.hand = false;
  if (tool) {
    app.recent = [id, ...app.recent.filter((r) => r !== id)].slice(0, 4);
    app.lastOf[tool.group.id] = id;
  }
  redraw(); emit('tool');
}

// ---- 下から出るシート。取っ手を下へ引くか、地図を押すと閉じる ----
let sheet = null;
export const sheetOpen = () => sheet?.key || null;
export function closeSheet() {
  if (!sheet) return;
  const { el, onClose } = sheet; sheet = null;
  el.classList.add('leave'); el.style.transform = '';
  setTimeout(() => el.remove(), 220);
  onClose?.(); emit('sheet');
}
export function openSheet({ key, title, body, back, tall = false, above = document.querySelector('.layout:not([hidden]) > .l1-low > .l1-bar')?.offsetHeight || 0, onClose, from }) {
  if (sheet) { const old = sheet; sheet = null; old.el.remove(); old.onClose?.(); }
  const el = h('section', `sheet${tall ? ' tall' : ''}`, '', { role: 'dialog', 'aria-label': title });
  el.style.bottom = `${above}px`;
  const head = h('header', 'sheet-head', '<i class="grab"></i>');
  if (back) head.append(btn('icon-btn', icon('back'), '戻る', back));
  head.append(h('h2', '', title), btn('icon-btn', icon('close'), '閉じる', closeSheet));
  const box = h('div', 'sheet-body');
  box.append(body); el.append(head, box);
  document.getElementById('hud').append(el);
  sheet = { el, key, onClose };
  if (from === undefined && !back) { el.classList.add('enter'); el.getBoundingClientRect(); el.classList.remove('enter'); }
  dragDown(head, el);
  emit('sheet');
  return el;
}
function dragDown(head, el) {
  let y0 = null, last = 0;
  head.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; y0 = e.clientY; last = 0; head.setPointerCapture(e.pointerId); el.classList.add('held'); });
  head.addEventListener('pointermove', (e) => { if (y0 === null) return; last = Math.max(0, e.clientY - y0); el.style.transform = `translateY(${last}px)`; });
  const end = () => { if (y0 === null) return; y0 = null; el.classList.remove('held'); if (last > 70) closeSheet(); else el.style.transform = ''; };
  head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
}

// ---- 道具の札(選んでいる道具)と、予定の帯(方式イ) ----
export function toolDock(compact = false) {
  const el = h('div', `dock${compact ? ' compact' : ''}`);
  const hint = () => {
    const t = app.tool;
    if (t.kind === 'none') return 'この見本では動きません';
    if (t.kind === 'tap') return '調べる所を押す';
    if (app.mode === 'trace') return app.hand ? '1本指で地図を動かせます' : { line: 'なぞった所に置く', area: '角から角へなぞる', point: '押して、離した所に置く' }[t.kind];
    return { line: '始点を押す', area: '始めの角を押す', point: '置く所を押す' }[t.kind];
  };
  const drawDock = () => {
    const { tool: t, plan: p } = app;
    el.hidden = !t; el.replaceChildren(); el.classList.toggle('planning', !!p && app.mode === 'confirm');
    if (!t) return;
    if (p && app.mode === 'confirm') {
      const n = t.kind === 'point' ? '' : ` ${p.count}マス`;
      const sub = !p.ok ? p.why : t.kind === 'line' && p.count === 1 ? '終点を押すか「終」を引く' : t.kind === 'area' && p.count === 1 ? '向かいの角を押すか「終」を引く' : p.tiles.length > p.count ? '赤いマスには置きません' : `残り ${money(app.funds - p.cost)}`;
      el.append(h('div', 'dock-text', `<b>${t.name}${n}</b><span class="${p.ok ? '' : 'bad'}">${sub}</span>`));
      el.append(h('output', 'dock-cost', money(p.cost)));
      el.append(firm('ghost', '取消', '', () => build.cancel()));
      const okb = firm('primary', '確定', '', () => build.commit()); okb.disabled = !p.ok; el.append(okb);
      return;
    }
    el.append(h('div', 'dock-art', toolArt(t, 36)));
    el.append(h('div', 'dock-text', `<b>${t.name} <small>${t.kind === 'tap' ? '' : costOf(t)}</small></b><span>${hint()}</span>`));
    if (canUndo()) el.append(firm('icon-btn', icon('undo'), '元に戻す', () => { app.funds += undo(); redraw(); emit('status'); emit('tool'); }));
    if (app.mode === 'trace' && !['tap', 'none'].includes(t.kind)) {
      const b = firm(`hand${app.hand ? ' on' : ''}`, `${icon(app.hand ? 'pen' : 'hand', 20)}<span>${app.hand ? '置く' : '動かす'}</span>`, '', () => { app.hand = !app.hand; emit('tool'); });
      el.append(b);
    }
    el.append(firm('icon-btn', icon('close'), '道具をやめる', () => pickTool(null)));
  };
  on('tool', drawDock); on('built', drawDock); on('mode', drawDock);
  let was = false;
  on('plan', () => { const now = !!app.plan; if (app.mode === 'confirm' || was !== now) drawDock(); was = now; });
  drawDock();
  return el;
}

// ---- 速度 ----
export function setSpeed(n) { if (n) app.lastSpeed = n; app.speed = n; emit('status'); }
const bars = (n) => `<span class="bars" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
export function speedControl(place) {
  const el = h('div', 'speed');
  const pop = h('div', `speed-pop ${place}`); pop.hidden = true;
  const toggle = btn('speed-toggle', '', '', () => { setSpeed(app.speed ? 0 : app.lastSpeed); });
  const more = btn('speed-more', '', '速さを選ぶ', (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; });
  const refresh = () => {
    toggle.innerHTML = icon(app.speed ? 'pause' : 'play', 20); toggle.setAttribute('aria-label', app.speed ? '止める' : '進める');
    more.innerHTML = `${bars(app.speed)}<span>${app.speed ? '速さ' : '停止中'}</span>`;
    pop.replaceChildren(...SPEEDS.map((s, i) => btn(`speed-item${i === app.speed ? ' on' : ''}`, `${i ? bars(i) : icon('pause', 18)}<span>${s.name}</span>`, '', () => { setSpeed(i); pop.hidden = true; })));
  };
  let shown = -1;
  on('speed', () => { if (shown !== app.speed) { shown = app.speed; refresh(); } }); refresh();
  on('maptouch', () => { pop.hidden = true; });
  el.append(toggle, more, pop);
  return el;
}

// ---- 需要の棒 ----
export const demand = () => `<span class="rci" role="img" aria-label="需要 住宅 高い、商業 少し高い、工業 低い"><i class="r" style="--v:.9"></i><i class="c" style="--v:.45"></i><i class="i neg" style="--v:.4"></i></span>`;
export const dateText = () => { const m = Math.floor(app.day / 25); return `${1950 + Math.floor(m / 12)}年${(m % 12) + 1}月`; };

// ---- 見本の切り替え(ゲームの画面の部品ではない) ----
export const LAYOUTS = [
  { n: 1, name: '下の道具バー', note: '分類を下に並べ、道具はシートから選ぶ' },
  { n: 2, name: '地図を最大に', note: '右下のボタン1つから全部の道具を開く' },
  { n: 3, name: '原作に近い並び', note: '道具の列を端に縦に置き、横に広げる' },
];
export const MODES = [
  { id: 'trace', name: 'ア なぞって置く', note: '道具を選ぶと、1本指でなぞった所に置く。地図は2本指で動かす' },
  { id: 'confirm', name: 'イ 置いてから確定', note: '1本指はいつも地図を動かす。範囲と費用を見てから「確定」を押す' },
];
export function modePicker() {
  const el = h('div', 'modes', '', { role: 'radiogroup', 'aria-label': '建設の方式' });
  const refresh = () => el.replaceChildren(...MODES.map((m) => {
    const b = btn(`mode${app.mode === m.id ? ' on' : ''}`, `<b>${m.name}</b><span>${m.note}</span>`, '', () => { build.cancel(); app.mode = m.id; app.hand = false; save(); emit('mode'); refresh(); });
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', app.mode === m.id); return b;
  }));
  refresh(); return el;
}
export function toggleRow(name, note, value, fn) {
  const b = btn(`toggle${value ? ' on' : ''}`, `<span><b>${name}</b>${note ? `<small>${note}</small>` : ''}</span><i></i>`, '', () => { const v = !b.classList.contains('on'); b.classList.toggle('on', v); b.setAttribute('aria-checked', v); fn(v); });
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', value); return b;
}
export function samplePill() {
  const b = btn('sample', '', '見本を切り替える', () => (sheetOpen() === 'sample' ? closeSheet() : openSample()));
  const refresh = () => { b.innerHTML = `${icon('compare', 18)}<span>案${app.layout}・${app.mode === 'trace' ? 'ア' : 'イ'}</span>`; };
  on('mode', refresh); refresh();
  return b;
}
function openSample() {
  const body = h('div', 'stack');
  const row = h('div', 'plan-row');
  for (const l of LAYOUTS) row.append(btn(`plan-pick${app.layout === l.n ? ' on' : ''}`, `<b>案${l.n}</b><span>${l.name}</span>`, '', () => { closeSheet(); location.hash = `#an${l.n}`; }));
  body.append(h('h3', '', '画面の案'), row, h('h3', '', '建設の方式'), modePicker());
  if (app.layout === 3) body.append(toggleRow('道具の列を左に置く', '', app.side === 'left', (v) => { app.side = v ? 'left' : 'right'; save(); emit('side'); }));
  const foot = h('div', 'two');
  foot.append(btn('ghost', '街を最初に戻す', '', () => { reset(); app.funds = 48250; pickTool(null); redraw(); emit('status'); closeSheet(); }), btn('ghost', '案くらべの画面へ', '', () => { closeSheet(); location.hash = '#top'; }));
  body.append(foot, h('p', 'note', '絵: Daniel Gimmer(Realm667)、CC BY 4.0。出典などは「案くらべの画面」の下にあります。'));
  openSheet({ key: 'sample', title: '見本の切り替え', body, tall: true });
}

// ---- 短い知らせ ----
let timer = 0;
on('toast', (text) => {
  let el = document.querySelector('.toast');
  if (!el) { el = h('div', 'toast', '', { role: 'status' }); document.getElementById('hud').append(el); }
  el.textContent = text; el.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => el.classList.remove('on'), 1900);
});
