// 方式イの「つまみ」。対象のマスから離した所に出し、線でつなぐ。
// 指はつまみの上にあるので、引いている間も対象のマスが指に隠れない。
import { app } from './app.js';
import { topOf, HW, HH } from './world.js';
import * as view from './view.js';

const R = 24, HIT = 28, GAP = 56, MIN = 72; // つまみの半径、押せる半径、対象の縁からの距離、対象の中心からの最小の距離
const Q = Math.SQRT1_2, C = 0.966, D = 0.259; // 45度と15度
// 出す向き。前にあるものを優先する(下、斜め下、横、斜め上、上)
const DIRS = [[0, 1, 0], [-Q, Q, 1], [Q, Q, 1], [-1, 0, 2.2], [1, 0, 2.2], [-Q, -Q, 3.2], [Q, -Q, 3.2], [0, -1, 4],
  // 画面の角の近くで、始点と終点のつまみが重ならないようにするための、少し傾けた向き
  [-D, C, 1.4], [D, C, 1.4], [-C, D, 2.6], [C, D, 2.6], [-C, -D, 2.8], [C, -D, 2.8], [-D, -C, 4.2], [D, -C, 4.2]];
const SPOTS = [...DIRS.map((d) => [...d, 0]), ...DIRS.map(([x, y, c]) => [x, y, c + 5, 75])]; // 後半は、近くに出せないときの遠い位置
export const blocks = [];      // 地図の上に重なっている部品の範囲(main.js が入れる)
let last = {}, held = null;

const size = () => (app.tool?.kind === 'point' ? app.tool.size : 1);
export const single = () => !!app.plan && app.plan.a.x === app.plan.b.x && app.plan.a.y === app.plan.b.y;
export function targetOf(part) { // 対象の中心(画面の座標)
  const p = app.plan[part === 'b' ? 'b' : 'a'], s = size();
  return view.toScreen(...topOf(p.x + s / 2, p.y + s / 2));
}
const reach = (dx, dy) => { const z = view.cam.z * size(); return 1 / (Math.abs(dx) / (HW * z) + Math.abs(dy) / (HH * z)); }; // 中心からひし形の縁まで
const active = () => app.plan && app.mode === 'confirm' && app.tool;

// 1つの対象について、向きごとの位置と、その悪さを出す
function options(part) {
  const [cx, cy] = targetOf(part), i = view.inset, m = R + 5, tiles = app.plan.tiles.map((t) => view.centerOf(t.x, t.y));
  return SPOTS.map(([dx, dy, base, far], n) => {
    const d = Math.max(MIN, reach(dx, dy) + GAP) + far, x = cx + dx * d, y = cy + dy * d;
    let cost = base - (last[part] === n ? 1.5 : 0); // 地図を動かすたびに向きが変わらないようにする
    const bad = x < i.left + m || x > view.vw - i.right - m || y < i.top + m || y > view.vh - i.bottom - m
      || blocks.some((b) => x > b.left - m && x < b.right + m && y > b.top - m && y < b.bottom + m);
    if (bad) cost += 1000;
    let over = 0; for (const [tx, ty] of tiles) if (Math.hypot(tx - x, ty - y) < R + 8) over++;
    return { part, n, x, y, bad, cost: cost + Math.min(3, over * 0.7) };
  });
}
export function layout() {
  if (!active()) { last = {}; return []; }
  let best;
  if (app.tool.kind === 'point') best = [options('a').reduce((p, q) => (q.cost < p.cost ? q : p))];
  else {
    const A = options('a'), B = options('b'), ta = targetOf('a'), tb = targetOf('b'); let low = Infinity;
    for (const a of A) for (const b of B) {
      let c = a.cost + b.cost;
      if (!a.bad && !b.bad && Math.hypot(a.x - b.x, a.y - b.y) < HIT * 2) c += 60;
      if (Math.hypot(a.x - tb[0], a.y - tb[1]) < R + 14) c += 20; // 相手の対象のマスに重ねない
      if (Math.hypot(b.x - ta[0], b.y - ta[1]) < R + 14) c += 20;
      if (c < low) { low = c; best = [a, b]; }
    }
  }
  for (const h of best) if (!h.bad) last[h.part] = h.n;
  return best.filter((h) => !h.bad); // 対象が画面の外にあるときは出さない
}

export function hit(x, y) {
  let best = null, d = HIT;
  for (const h of layout()) { const k = Math.hypot(h.x - x, h.y - y); if (k <= d) { d = k; best = h; } }
  return best;
}
export function grab(h, x, y) {
  const [cx, cy] = targetOf(h.part);
  // 始点だけのときに「始」を引いたら、始点の位置を直す(終点も一緒に動く)
  held = { part: h.part === 'a' && app.tool.kind !== 'point' && single() ? 'ab' : h.part, dx: x - cx, dy: y - cy, ox: h.x - x, oy: h.y - y, x, y };
  return held.part;
}
export function follow(x, y) { held.x = x; held.y = y; view.redraw(); return [x - held.dx, y - held.dy]; }
export function drop() { held = null; view.redraw(); }

function outline(c, part, on) {
  const [x, y] = targetOf(part), z = view.cam.z * size(), w = HW * z, h = HH * z, end = part === 'b';
  c.beginPath(); c.moveTo(x, y - h); c.lineTo(x + w, y); c.lineTo(x, y + h); c.lineTo(x - w, y); c.closePath();
  if (app.tool.kind !== 'point') { c.fillStyle = 'rgba(255,255,255,.5)'; c.fill(); }
  c.lineJoin = 'round';
  c.lineWidth = on ? 9 : 6; c.strokeStyle = end ? '#fff' : '#0B55A5'; c.stroke();
  c.lineWidth = on ? 4.5 : 2.5; c.strokeStyle = end ? '#0B55A5' : '#fff'; c.stroke();
}
function knob(c, part, x, y, on) {
  const [tx, ty] = targetOf(part), d = Math.hypot(x - tx, y - ty) || 1, ux = (x - tx) / d, uy = (y - ty) / d, r = Math.min(reach(ux, uy), d), end = part === 'b';
  c.lineCap = 'round'; c.beginPath(); c.moveTo(tx + ux * r, ty + uy * r); c.lineTo(x, y);
  c.lineWidth = 7; c.strokeStyle = '#0B55A5'; c.stroke(); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
  c.beginPath(); c.arc(x, y, on ? R + 4 : R, 0, 7); c.fillStyle = '#fff'; c.fill();
  c.beginPath(); c.arc(x, y, on ? R + 1.5 : R - 2.5, 0, 7); c.fillStyle = end ? '#0B55A5' : '#fff'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#0B55A5'; c.stroke();
  c.fillStyle = end ? '#fff' : '#0B55A5';
  for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { // 四方の三角: 引けることを示す
    c.beginPath(); c.moveTo(x + a * 18, y + b * 18); c.lineTo(x + a * 13 - b * 4.5, y + b * 13 + a * 4.5); c.lineTo(x + a * 13 + b * 4.5, y + b * 13 - a * 4.5); c.fill();
  }
  if (app.tool.kind === 'point') { c.lineWidth = 3; c.strokeStyle = c.fillStyle; c.beginPath(); c.moveTo(x - 10, y); c.lineTo(x + 10, y); c.moveTo(x, y - 10); c.lineTo(x, y + 10); c.stroke(); return; }
  c.font = '700 16px system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(end ? '終' : '始', x, y + 0.5);
}
export function paint(c) {
  if (!active()) { last = {}; return; }
  const point = app.tool.kind === 'point', now = held && (held.part === 'b' ? 'b' : 'a');
  // 始点と終点が同じマスのときは、枠は1つでよい
  if (!point && !single()) outline(c, now === 'b' ? 'a' : 'b', false);
  outline(c, now || 'a', !!held);
  if (held) { knob(c, now, held.x + held.ox, held.y + held.oy, true); return; } // 引いている間は、ほかのつまみを消す
  for (const h of layout()) knob(c, h.part, h.x, h.y, false);
}
