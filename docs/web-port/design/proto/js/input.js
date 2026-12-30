// 地図の上の指の操作。Pointer Events だけを使う。
import { app, emit } from './app.js';
import * as view from './view.js';
import * as build from './build.js';
import * as handles from './handles.js';

const pts = new Map();
let act = null, start = null, pinch = null, trail = [], fling = null, moved = false;
const SLOP = 9;
const placing = () => app.tool && app.tool.kind !== 'tap' && app.tool.kind !== 'none';

export function init(el) {
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', lost);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => { e.preventDefault(); view.zoomAt(view.cam.z * Math.exp(-e.deltaY / 400), e.offsetX, e.offsetY); }, { passive: false });
  // Safari のページ全体の拡大を止める
  for (const n of ['gesturestart', 'gesturechange']) document.addEventListener(n, (e) => e.preventDefault(), { passive: false });
  view.addTicker(tick);
}

function showFinger(p) { Object.assign(view.finger, { on: true, x: p.x, y: p.y }); view.redraw(); }
function hideFinger() { view.finger.on = false; view.redraw(); }

function down(e) {
  if (e.button > 0) return;
  view.canvas.setPointerCapture(e.pointerId);
  const p = { x: e.offsetX, y: e.offsetY };
  pts.set(e.pointerId, p); fling = null; view.stopGlide(); emit('maptouch');
  if (pts.size === 1) {
    start = { ...p }; moved = false; trail = [];
    if (app.mode === 'trace' && placing() && !app.hand) { act = { kind: 'trace' }; build.begin(view.tileAt(p.x, p.y)); showFinger(p); return; }
    const h = app.mode === 'confirm' && placing() && handles.hit(p.x, p.y);
    if (h) { const first = app.tool.kind !== 'point' && handles.single(); build.grab(); act = { kind: 'grip', part: handles.grab(h, p.x, p.y), first }; view.redraw(); return; }
    act = { kind: 'pan' };
  } else if (pts.size === 2) {
    // 2本目の指が付いたら、描きかけは取り消して地図の操作に変える
    if (act?.kind === 'trace') build.cancel();
    handles.drop(); hideFinger(); act = { kind: 'pinch' }; beginPinch();
  }
}
function pair() { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; }
function beginPinch() { const m = pair(); pinch = { z: view.cam.z, d: m.d, x: m.x, y: m.y }; trail = []; }

function move(e) {
  const p = pts.get(e.pointerId);
  if (!p) return;
  const dx = e.offsetX - p.x, dy = e.offsetY - p.y;
  p.x = e.offsetX; p.y = e.offsetY;
  if (act?.kind === 'pinch') {
    if (pts.size < 2) return;
    const m = pair();
    view.pan(m.x - pinch.x, m.y - pinch.y); view.zoomAt(pinch.z * m.d / pinch.d, m.x, m.y);
    trace(e.timeStamp, m.x - pinch.x, m.y - pinch.y); pinch.x = m.x; pinch.y = m.y;
    return;
  }
  if (act?.kind === 'pan') {
    if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < SLOP) return;
    moved = true;
    view.pan(dx, dy); trace(e.timeStamp, dx, dy);
    return;
  }
  if (act?.kind === 'grip') { if (Math.hypot(p.x - start.x, p.y - start.y) >= SLOP) moved = true; build.drag(view.tileAt(...handles.follow(p.x, p.y)), act.part); return; }
  if (act) { showFinger(p); build.drag(view.tileAt(p.x, p.y)); }
}
function trace(t, dx, dy) { trail.push([t, dx, dy]); while (trail.length && t - trail[0][0] > 90) trail.shift(); }
function release(t) {
  const live = trail.filter((q) => t - q[0] < 90);
  if (live.length < 2) return;
  const span = Math.max(16, t - live[0][0]);
  const vx = live.reduce((s, q) => s + q[1], 0) / span, vy = live.reduce((s, q) => s + q[2], 0) / span;
  if (Math.hypot(vx, vy) > 0.15) fling = { vx, vy };
}

function up(e) {
  const p = pts.get(e.pointerId);
  if (!p) return;
  pts.delete(e.pointerId);
  if (act?.kind === 'pinch') {
    // 倍率を1/3刻みにそろえる(絵の画素の大きさを均一にするため)
    if (pts.size === 1) { act = { kind: 'pan' }; moved = true; trail = []; start = { ...[...pts.values()][0] }; const z = Math.max(2 / 3, Math.round(view.cam.z * 3) / 3); if (Math.abs(z - view.cam.z) > 0.01) snap(z); }
    return;
  }
  if (pts.size) return;
  const kind = act?.kind, first = act?.first; act = null;
  if (kind === 'pan') {
    if (moved) release(e.timeStamp); else tap(p);
  } else if (kind === 'trace') { hideFinger(); if (!build.commit()) build.cancel(); }
  else if (kind === 'grip') {
    handles.drop();
    if (first && !moved) tap(p); // 終点を待っているときにつまみを押しただけなら、つまみの下のマスを終点にする
  }
}
function snap(z) { const m = pinch, [wx, wy] = view.toWorld(m.x, m.y); view.glideTo({ z, x: wx - (m.x - view.vw / 2) / z, y: wy - (m.y - view.vh / 2) / z }, 120); }
function lost(e) { pts.delete(e.pointerId); if (act?.kind === 'trace') build.cancel(); handles.drop(); hideFinger(); if (!pts.size) act = null; }

function tap(p) {
  const f = view.tileAt(p.x, p.y);
  if (f[0] < 0 || f[1] < 0 || f[0] >= 64 || f[1] >= 64) return;
  if (app.tool?.kind === 'none') { emit('toast', `「${app.tool.name}」は、この見本では動きません`); return; }
  if (!placing()) { emit('query', build.cellOf(f)); return; }
  if (app.mode !== 'confirm') { emit('toast', '「動かす」になっています。置くときは「置く」に戻します'); return; }
  // 1回目で始点、2回目からは終点を動かす
  if (app.plan && app.tool.kind !== 'point') { build.grab(); build.drag(f, 'b'); } else build.begin(f);
}

const EDGE = 38;
function tick(dt) {
  if (fling) {
    view.pan(fling.vx * dt, fling.vy * dt);
    const k = Math.exp(-dt / 260); fling.vx *= k; fling.vy *= k;
    if (Math.hypot(fling.vx, fling.vy) < 0.02) fling = null;
  }
  if (act?.kind === 'trace' || act?.kind === 'grip') {
    // 指している所が地図の端に来たら地図を送る。つまみを引いているときは、指ではなく対象のマスの位置で決める
    const p = [...pts.values()][0], i = view.inset;
    if (!p) return;
    const [x, y] = act.kind === 'grip' ? handles.follow(p.x, p.y) : [p.x, p.y];
    const push = (v, lo, hi, w) => (v < lo + w ? 1 - Math.max(0, v - lo) / w : v > hi - w ? -(1 - Math.max(0, hi - v) / w) : 0);
    const toward = (k, went) => (k * went < -12 * Math.abs(k) ? k : 0); // 端の近くで引き始めても、端へ向かうまでは送らない
    const sx = toward(push(x, i.left, view.vw - i.right, EDGE) || push(p.x, 0, view.vw, 20), p.x - start.x);
    const sy = toward(push(y, i.top, view.vh - i.bottom, EDGE) || push(p.y, 0, view.vh, 20), p.y - start.y);
    if (sx || sy) { const v = act.kind === 'grip' ? 0.16 : 0.32; view.pan(sx * dt * v, sy * dt * v); build.drag(view.tileAt(x, y), act.part); }
  }
}
export const busy = () => !!act && act.kind !== 'pan';
