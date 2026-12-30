// 入口。#top は案を比べる画面、#an1〜#an3 は各案。
import { app, on, emit, load } from './app.js';
import { loadSprites } from './sprites.js';
import { SPEEDS } from './catalog.js';
import * as world from './world.js';
import * as view from './view.js';
import * as input from './input.js';
import * as handles from './handles.js';
import { closeSheet, sheetOpen, LAYOUTS, modePicker, pickTool } from './ui.js';
import './panels.js';
import * as l1 from './layout1.js';
import * as l2 from './layout2.js';
import * as l3 from './layout3.js';

const $ = (id) => document.getElementById(id);
const mounts = { 1: l1, 2: l2, 3: l3 };
const roots = {};
let parts = {};

load();
$('modes').append(modePicker());
on('mode', () => { const m = $('modes'); m.replaceChildren(modePicker()); view.redraw(); });

function measure() {
  if (!parts.top) return;
  const hud = $('hud').getBoundingClientRect(), t = parts.top.getBoundingClientRect(), b = parts.bottom.getBoundingClientRect(), s = parts.strip?.getBoundingClientRect();
  view.inset.top = app.layout === 2 ? 0 : t.bottom - hud.top;
  view.inset.bottom = hud.bottom - b.top;
  view.inset.left = s && app.side === 'left' ? s.width : 0;
  view.inset.right = s && app.side === 'right' ? s.width : 0;
  // つまみを重ねない範囲
  handles.blocks.length = 0;
  for (const e of $('hud').querySelectorAll('.layout:not([hidden]) :is(.sample, .zoom-pair, .l2-status)')) { const r = e.getBoundingClientRect(); handles.blocks.push({ left: r.left - hud.left, right: r.right - hud.left, top: r.top - hud.top, bottom: r.bottom - hud.top }); }
  view.redraw();
}
on('inset', () => requestAnimationFrame(measure));
on('tool', () => requestAnimationFrame(measure));
let planned = false; // 予定の帯が出ると、下の部品の高さが変わる
on('plan', () => { if (planned !== !!app.plan) { planned = !!app.plan; requestAnimationFrame(measure); } });

let looked = false;
function route() {
  // 何も指定しなければ、選ばれた案1で始める。#top は案を比べる画面
  const m = location.hash === '#top' ? null : /^#an([123])$/.exec(location.hash) || [0, 1];
  $('top').hidden = !!m; $('stage').hidden = !m;
  closeSheet();
  if (!m) return;
  app.layout = +m[1];
  $('hud').dataset.layout = app.layout;
  for (const n in roots) roots[n].el.hidden = +n !== app.layout;
  if (!roots[app.layout]) {
    const el = document.createElement('div'); el.className = `layout l${app.layout}`; $('hud').append(el);
    roots[app.layout] = { el, parts: mounts[app.layout].mount(el) };
  }
  parts = roots[app.layout].parts;
  emit('status'); emit('speed'); emit('tool'); emit('mode');
  requestAnimationFrame(() => { measure(); if (!looked) { looked = true; view.lookAt(36, 27, 2, false); } });
}
on('status', () => emit('speed'));
on('maptouch', () => { if (sheetOpen()) closeSheet(); });

view.addPainter(handles.paint); view.init($('map')); input.init($('map'));
let clock = 0;
view.addTicker((dt) => {
  // 年月だけを進める。街は変わらない
  clock += dt * SPEEDS[app.speed].days / 1000;
  if (clock >= 1 && !input.busy()) { const before = Math.floor(app.day / 25); app.day += Math.floor(clock); clock %= 1; if (Math.floor(app.day / 25) !== before) emit('date'); }
});
on('date', () => emit('status'));

for (const l of LAYOUTS) $(`go${l.n}`).addEventListener('click', () => { pickTool(null); location.hash = `#an${l.n}`; });
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

const bar = $('load');
loadSprites((p) => bar.style.setProperty('--p', p)).then(() => {
  world.reset(); view.redraw(); document.documentElement.classList.add('ready');
  addEventListener('hashchange', route); route();
  window.proto = { app, view, world, handles }; // 確認用
});
