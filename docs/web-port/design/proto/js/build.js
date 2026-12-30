// 建設の予定を作る、費用を出す、置く。方式アと方式イの両方がこれを使う。
import { app, emit, money } from './app.js';
import { cell, change, inside } from './world.js';
import { finger, redraw } from './view.js';

const key = (x, y) => `${x},${y}`;
const step1 = ([x0, y0], [x1, y1]) => { // 辺でつながるマスの並び
  const out = []; let x = x0, y = y0; const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
  let ix = 0, iy = 0;
  while (ix < dx || iy < dy) { if ((ix + 0.5) * dy < (iy + 0.5) * dx) { x += sx; ix++; } else { y += sy; iy++; } out.push([x, y]); }
  return out;
};
function corner(a, b) { // 長い向きを先に進む、角が1つの線
  const out = [[a.x, a.y]]; let { x, y } = a; const alongX = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const goX = () => { while (x !== b.x) { x += Math.sign(b.x - x); out.push([x, y]); } };
  const goY = () => { while (y !== b.y) { y += Math.sign(b.y - y); out.push([x, y]); } };
  if (alongX) { goX(); goY(); } else { goY(); goX(); }
  return out;
}

function evaluate(tool, a, b, path) {
  let list;
  if (tool.kind === 'line') { const seen = new Set(); list = (path || corner(a, b)).filter(([x, y]) => !seen.has(key(x, y)) && seen.add(key(x, y))); }
  else {
    const s = tool.kind === 'point' ? tool.size : 0;
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = s ? a.x + s - 1 : Math.max(a.x, b.x), y1 = s ? a.y + s - 1 : Math.max(a.y, b.y);
    list = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) list.push([x, y]);
  }
  const tiles = []; let cost = 0, count = 0, water = false, used = false;
  for (const [x, y] of list) {
    const c = cell(x, y); let ok = !!c, price = tool.cost;
    if (c) {
      if (tool.kind === 'line') { ok = tool.under ? !c.water : !c.water && !c.b; if (ok && c[tool.under || { road: 'road', rail: 'rail', wires: 'wire' }[tool.id]]) price = 0; }
      else if (tool.id === 'demolish') ok = !!(c.b || c.road || c.rail || c.wire || c.tree || c.rubble || c.pipe || c.subway);
      else if (tool.id === 'dezone') ok = c.zone > 0;
      else if (tool.id === 'trees') { ok = !c.b && !c.water && !c.road && !c.rail && !c.wire && c.tree < 7; }
      else ok = !c.water && !c.b && !c.road && !c.rail && !c.wire;
      if (c.water) water = true; else if (!ok) used = true;
    }
    if (ok && tool.zone && c.zone === tool.zone) price = 0;
    if (ok) { count++; cost += price; }
    tiles.push({ x, y, ok });
  }
  if (tool.kind === 'point') cost = tool.cost;
  const all = count === tiles.length;
  let why = '';
  if (tool.kind === 'area' ? count === 0 : !all) why = water && tool.id !== 'demolish' ? '水の上には置けません' : used ? (tool.id === 'demolish' ? '壊すものがありません' : tool.id === 'dezone' ? '区画がありません' : '空いていないマスがあります') : 'ここには置けません';
  else if (cost > app.funds) why = '資金が足りません';
  return { a, b, path, tiles, cost, count, ok: !why, why };
}

const clampTile = (v) => Math.min(63, Math.max(0, v));
export const cellOf = ([fx, fy]) => ({ x: clampTile(Math.floor(fx)), y: clampTile(Math.floor(fy)) });
function origin([fx, fy], s) { return { x: Math.min(64 - s, Math.max(0, Math.round(fx - s / 2))), y: Math.min(64 - s, Math.max(0, Math.round(fy - s / 2))) }; }

// 指がマスの境目をわずかに越えただけでは隣へ移さない(線が階段状になるのを減らす)
let stuck = null;
function sticky([fx, fy]) {
  const hold = (f, c) => (c !== null && f > c - 0.25 && f < c + 1.25 ? c : clampTile(Math.floor(f)));
  stuck = { x: hold(fx, stuck ? stuck.x : null), y: hold(fy, stuck ? stuck.y : null) };
  return { ...stuck };
}

function show(plan) {
  app.plan = plan;
  finger.text = !plan ? '' : plan.ok ? (app.tool.kind === 'point' ? money(plan.cost) : `${plan.count}マス ${money(plan.cost)}`) : plan.why;
  redraw(); emit('plan');
}
export function begin(f) {
  const tool = app.tool; stuck = null;
  if (tool.kind === 'point') { const a = origin(f, tool.size); show(evaluate(tool, a, a)); return; }
  const a = sticky(f); show(evaluate(tool, a, a, app.mode === 'trace' && tool.kind === 'line' ? [[a.x, a.y]] : null));
}
export function drag(f, part = 'b') {
  const tool = app.tool, p = app.plan;
  if (!p) return;
  if (tool.kind === 'point') { // 置く位置の中心から少し外れただけでは動かさない
    const s = tool.size / 2; if (Math.abs(f[0] - p.a.x - s) < 0.65 && Math.abs(f[1] - p.a.y - s) < 0.65) return;
    const a = origin(f, tool.size); if (a.x !== p.a.x || a.y !== p.a.y) show(evaluate(tool, a, a)); return;
  }
  const c = sticky(f);
  if (p.path) {
    const path = p.path, tail = path[path.length - 1];
    if (c.x === tail[0] && c.y === tail[1]) return;
    for (const q of step1(tail, [c.x, c.y])) {
      const prev = path[path.length - 2];
      if (prev && prev[0] === q[0] && prev[1] === q[1]) path.pop(); else path.push(q); // 来た道を戻ると短くなる
    }
    show(evaluate(tool, p.a, c, path)); return;
  }
  const next = part === 'ab' ? { a: c, b: c } : { a: p.a, b: p.b, [part]: c };
  if (next.a.x !== p.a.x || next.a.y !== p.a.y || next.b.x !== p.b.x || next.b.y !== p.b.y) show(evaluate(tool, next.a, next.b));
}
export function grab() { stuck = null; }
export function cancel() { show(null); }

export function commit() {
  const { tool, plan } = app;
  if (!plan) return false;
  if (!plan.ok) { emit('toast', plan.why); return false; }
  const list = plan.tiles.filter((p) => p.ok).map((p) => [p.x, p.y]);
  if (tool.id === 'demolish') { // 建物は1マスでも含めば全体を壊す
    const seen = new Set(list.map(([x, y]) => key(x, y)));
    for (const [x, y] of [...list]) { const b = cell(x, y).b; if (b) for (let j = 0; j < b.s; j++) for (let i = 0; i < b.s; i++) if (!seen.has(key(b.x + i, b.y + j))) { seen.add(key(b.x + i, b.y + j)); list.push([b.x + i, b.y + j]); } }
  }
  const b = { id: tool.img, x: plan.a.x, y: plan.a.y, s: tool.size };
  change(list, (c, x, y, i) => {
    c.rubble = 0;
    if (tool.id === 'demolish') { const had = c.b; Object.assign(c, { road: 0, rail: 0, wire: 0, tree: 0, b: null, pipe: 0, subway: 0 }); if (had) c.rubble = 1 + (i % 4); }
    else if (tool.id === 'dezone') c.zone = 0;
    else if (tool.id === 'trees') c.tree = Math.min(7, c.tree + 3);
    else if (tool.id === 'water') { c.water = 1; c.tree = 0; c.zone = 0; }
    else if (tool.under) c[tool.under] = 1;
    else if (tool.zone) { c.zone = tool.zone; c.tree = 0; }
    else if (tool.kind === 'point') { c.b = b; c.tree = 0; c.zone = 0; }
    else { c[{ road: 'road', rail: 'rail', wires: 'wire' }[tool.id]] = 1; c.tree = 0; }
  }, plan.cost);
  app.funds -= plan.cost;
  show(null); emit('status'); emit('built');
  return true;
}
export { inside };
