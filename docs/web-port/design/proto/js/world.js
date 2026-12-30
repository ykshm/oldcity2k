// 仮の街のデータと、街全体を等倍で1枚の画像に描く処理。シミュレーションは無い。
import { HOUSES, BIG } from './catalog.js';
import { IMG } from './sprites.js';

export const N = 64;
export const HW = 16;
export const HH = 8;
export const TOP = 240;
export const W = N * 32;
export const H = TOP + N * 16 + 8;
export const OX = N * HW;

export const idx = (x, y) => y * N + x;
export const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
// マスの上の頂点の位置(街全体の画像の画素)
export const topOf = (x, y) => [(x - y) * HW + OX, (x + y) * HH + TOP];
export const toTile = (wx, wy) => {
  const u = (wx - OX) / HW, v = (wy - TOP) / HH;
  return [(u + v) / 2, (v - u) / 2];
};

const blank = () => ({ water: 0, road: 0, rail: 0, wire: 0, zone: 0, tree: 0, rubble: 0, b: null, pipe: 0, subway: 0 });
export let cells = [];
export const cell = (x, y) => (inside(x, y) ? cells[idx(x, y)] : null);

// つながりの向き(北東1、南東2、南西4、北西8)から絵の番号の差を出す表。network.rs と同じ。
const SHAPE = [0, 0, 1, 6, 0, 0, 7, 11, 1, 9, 1, 10, 8, 13, 12, 14];
const SIDES = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
const links = (x, y, key) => SIDES.reduce((m, [dx, dy, bit]) => m | (cell(x + dx, y + dy)?.[key] ? bit : 0), 0);

export function generate() {
  let seed = 20261230;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  cells = Array.from({ length: N * N }, blank);
  const river = (y) => 45 + Math.round(Math.sin(y / 9) * 3 + Math.sin(y / 4) * 1.2);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = cell(x, y);
    if (x >= river(y) && x < river(y) + 5) c.water = 1;
    else if (x >= river(y) + 6 && rnd() < 0.62) c.tree = 1 + Math.floor(rnd() * 7);
    else if ((x < 6 || y < 5 || y > 56) && rnd() < 0.5) c.tree = 1 + Math.floor(rnd() * 7);
    else if (rnd() < 0.03) c.tree = 1 + Math.floor(rnd() * 3);
  }
  const X0 = 8, X1 = 32, Y0 = 8, Y1 = 50, S = 6;
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
    const c = cell(x, y); c.tree = 0;
    if ((x - X0) % S === 0 || (y - Y0) % (S + 1) === 0) c.road = 1;
  }
  const fits = (x, y, s) => { for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const c = cell(x + i, y + j); if (!c || c.road || c.b || c.water || c.rail || c.wire) return false; } return true; };
  const put = (id, x, y, s, zone) => { const b = { id, x, y, s }; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const c = cell(x + i, y + j); c.b = b; c.tree = 0; c.zone = zone; } };
  const civic = [[1207, 4, 26, 44], [1210, 3, 15, 9], [1211, 3, 21, 23], [1209, 3, 9, 30], [1214, 3, 15, 30], [1213, 3, 21, 16], [1208, 3, 21, 9], [1215, 4, 9, 44]];
  for (const [id, s, x, y] of civic) if (fits(x, y, s)) put(id, x, y, s, 0);
  for (let by = Y0; by < Y1; by += S + 1) for (let bx = X0; bx < X1; bx += S) {
    const cx = (bx - X0) / S, cy = (by - Y0) / (S + 1);
    const zone = cy >= 5 ? 5 + (cx % 2) : cx === 2 && cy < 4 ? 4 : cx === 3 ? (cy < 3 ? 4 : 3) : cy % 2 ? 1 : 2;
    for (let y = by + 1; y < by + S + 1 && y < Y1; y++) for (let x = bx + 1; x < bx + S; x++) {
      const c = cell(x, y);
      if (c.b) continue;
      c.zone = zone;
      if (rnd() < 0.18) continue;
      const big = BIG[zone], two = !(zone % 2);
      if (big && rnd() < 0.16 && x + 3 <= bx + S && y + 3 <= by + S + 1 && fits(x, y, 3)) put(pick(big), x, y, 3, zone);
      else if (two && rnd() < 0.6 && x + 2 <= bx + S && y + 2 <= by + S + 1 && fits(x, y, 2)) put(pick(HOUSES[zone]), x, y, 2, zone);
      else if (rnd() < 0.72) put(pick(HOUSES[zone % 2 ? zone : zone - 1]), x, y, 1, zone);
    }
  }
  // 街の外へ出る道路と電線
  for (let x = X1; x < 41; x++) { cell(x, 29).road = 1; cell(x, 29).tree = 0; }
  for (let y = 46; y < 60; y++) { const c = cell(35, y); c.wire = 1; c.tree = 0; }
  for (let x = 30; x < 36; x++) { const c = cell(x, 46); if (!c.b) { c.wire = 1; c.tree = 0; } }
}

export const surface = document.createElement('canvas');
surface.width = W; surface.height = H;
const g = surface.getContext('2d');

export function spriteAt(ctx, id, x, y, s = 1) {
  const im = IMG[id];
  if (!im) return;
  const [tx, ty] = topOf(x, y);
  // 絵の下の端を、占める範囲の手前の角に合わせる
  ctx.drawImage(im, tx - HW * s, ty + 16 * s + 1 - im.naturalHeight);
}

function groundOf(x, y, c) {
  if (c.water) {
    const dry = SIDES.reduce((m, [dx, dy, bit]) => { const n = cell(x + dx, y + dy); return m | (n && !n.water ? bit : 0); }, 0);
    return { 0: 1270, 8: 1271, 1: 1272, 2: 1273, 4: 1274, 9: 1275, 3: 1276, 6: 1277, 12: 1278 }[dry] || (dry === 5 ? 1272 : dry === 10 ? 1271 : 1283);
  }
  if (c.zone && !c.b && !c.road && !c.rail) return 1290 + c.zone;
  return 1256;
}

export function paint() {
  g.clearRect(0, 0, W, H);
  g.imageSmoothingEnabled = false;
  for (let d = 0; d < 2 * N - 1; d++) for (let x = Math.max(0, d - N + 1); x <= Math.min(d, N - 1); x++) {
    const y = d - x; spriteAt(g, groundOf(x, y, cell(x, y)), x, y);
  }
  const items = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = cell(x, y), k = x + y;
    if (c.b) { if (c.b.x === x && c.b.y === y) items.push([k + c.b.s - 1, c.b.id, x, y, c.b.s]); continue; }
    const straight = (key) => links(x, y, key) & 5 ? 0 : 1;
    if (c.road && c.wire) items.push([k, 1067 + (straight('road') ? 1 : 0), x, y, 1]);
    else if (c.road && c.rail) items.push([k, 1069 + (straight('road') ? 1 : 0), x, y, 1]);
    else if (c.rail && c.wire) items.push([k, 1071 + (straight('rail') ? 1 : 0), x, y, 1]);
    else if (c.road) items.push([k, 1029 + SHAPE[links(x, y, 'road')], x, y, 1]);
    else if (c.rail) items.push([k, 1044 + SHAPE[links(x, y, 'rail')], x, y, 1]);
    else if (c.wire) items.push([k, 1014 + SHAPE[links(x, y, 'wire')], x, y, 1]);
    else if (c.rubble) items.push([k, 1000 + c.rubble, x, y, 1]);
    else if (c.tree) items.push([k, 1005 + c.tree, x, y, 1]);
  }
  items.sort((a, b) => a[0] - b[0]);
  for (const [, id, x, y, s] of items) spriteAt(g, id, x, y, s);
}

// 置いた内容を戻すための記録
const history = [];
export const canUndo = () => history.length > 0;
export function change(list, edit, cost) {
  history.push({ cost, before: list.map(([x, y]) => [idx(x, y), { ...cell(x, y) }]) });
  if (history.length > 30) history.shift();
  list.forEach(([x, y], i) => edit(cell(x, y), x, y, i));
  paint();
}
export function undo() {
  const h = history.pop();
  if (!h) return 0;
  for (const [i, c] of h.before) cells[i] = c;
  paint();
  return h.cost;
}
export function reset() { history.length = 0; generate(); paint(); }
