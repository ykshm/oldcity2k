// 地図の表示。街全体の画像を拡大して写し、その上に予定や取っ手を描く。
import { app } from './app.js';
import { surface, spriteAt, topOf, toTile, W, H, TOP, OX, N, HW, HH, cells, idx } from './world.js';

export const MIN_Z = 0.6;
export const MAX_Z = 4;
export const cam = { x: 0, y: 0, z: 2 };
// 画面の端から、ほかの部品が覆っている幅(中心の計算と、端での自動の移動に使う)
export const inset = { top: 0, right: 0, bottom: 0, left: 0 };
export let canvas, ctx, vw = 0, vh = 0, dpr = 1;
export const finger = { on: false, x: 0, y: 0, text: '' };

let dirty = true;
const tickers = new Set(), painters = [];
export const addPainter = (fn) => painters.push(fn);
export const redraw = () => { dirty = true; };
export const addTicker = (fn) => tickers.add(fn);

export function init(el) {
  canvas = el; ctx = el.getContext('2d');
  resize();
  new ResizeObserver(resize).observe(el);
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(50, now - last); last = now;
    for (const fn of tickers) fn(dt, now);
    if (dirty) { dirty = false; draw(); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
function resize() {
  vw = canvas.clientWidth; vh = canvas.clientHeight;
  dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  dirty = true;
}
export const toWorld = (sx, sy) => [(sx - vw / 2) / cam.z + cam.x, (sy - vh / 2) / cam.z + cam.y];
export const toScreen = (wx, wy) => [(wx - cam.x) * cam.z + vw / 2, (wy - cam.y) * cam.z + vh / 2];
export const tileAt = (sx, sy) => toTile(...toWorld(sx, sy));
export const centerOf = (x, y) => { const [a, b] = topOf(x, y); return toScreen(a, b + HH); };

export function clamp() {
  cam.z = Math.min(MAX_Z, Math.max(MIN_Z, cam.z));
  // 地図のひし形の外へ中心が出ないようにする
  let [tx, ty] = toTile(cam.x, cam.y);
  tx = Math.min(N, Math.max(0, tx)); ty = Math.min(N, Math.max(0, ty));
  cam.x = (tx - ty) * HW + OX; cam.y = (tx + ty) * HH + TOP;
  dirty = true;
}
export function pan(dx, dy) { cam.x -= dx / cam.z; cam.y -= dy / cam.z; clamp(); }
export function zoomAt(z, sx, sy) {
  const [wx, wy] = toWorld(sx, sy);
  cam.z = Math.min(MAX_Z, Math.max(MIN_Z, z));
  cam.x = wx - (sx - vw / 2) / cam.z; cam.y = wy - (sy - vh / 2) / cam.z;
  clamp();
}
let glide = null;
export function glideTo(to, ms = 220) {
  const from = { ...cam }, target = { ...from, ...to };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { Object.assign(cam, target); clamp(); return; }
  glide = { from, target, t: 0, ms };
}
export const stopGlide = () => { glide = null; };
addTicker((dt) => {
  if (!glide) return;
  glide.t += dt;
  const k = Math.min(1, glide.t / glide.ms), e = 1 - (1 - k) ** 3;
  for (const key of ['x', 'y', 'z']) cam[key] = glide.from[key] + (glide.target[key] - glide.from[key]) * e;
  clamp();
  if (k === 1) glide = null;
});
export function lookAt(x, y, z = cam.z, smooth = true) {
  const [a, b] = topOf(x, y);
  const offX = (inset.left - inset.right) / 2 / z, offY = (inset.top - inset.bottom) / 2 / z;
  const to = { x: a - offX, y: b + HH - offY, z };
  if (smooth) glideTo(to); else { Object.assign(cam, to); clamp(); }
}
export function stepZoom(dir) {
  const steps = [0.6667, 1, 1.3333, 2, 3, 4], cx = (vw + inset.left - inset.right) / 2, cy = (vh + inset.top - inset.bottom) / 2;
  const next = dir > 0 ? steps.find((s) => s > cam.z + 0.05) || MAX_Z : [...steps].reverse().find((s) => s < cam.z - 0.05) || steps[0];
  const [wx, wy] = toWorld(cx, cy);
  glideTo({ x: wx - (cx - vw / 2) / next, y: wy - (cy - vh / 2) / next, z: next });
}

const diamond = (c, x, y, s = 1) => {
  const [tx, ty] = topOf(x, y);
  c.moveTo(tx, ty); c.lineTo(tx + HW * s, ty + HH * s); c.lineTo(tx, ty + 16 * s); c.lineTo(tx - HW * s, ty + HH * s); c.closePath();
};

function under(c, key, color) {
  c.strokeStyle = color; c.lineWidth = 3.5; c.lineCap = 'round'; c.beginPath();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!cells[idx(x, y)][key]) continue;
    const [tx, ty] = topOf(x, y); c.moveTo(tx, ty + HH); c.lineTo(tx, ty + HH);
    if (x + 1 < N && cells[idx(x + 1, y)][key]) { c.moveTo(tx, ty + HH); c.lineTo(tx + HW, ty + 16); }
    if (y + 1 < N && cells[idx(x, y + 1)][key]) { c.moveTo(tx, ty + HH); c.lineTo(tx - HW, ty + 16); }
  }
  c.stroke();
}

function scene(c, z, cx, cy, ox, oy) {
  c.save();
  c.translate(ox, oy); c.scale(z, z); c.translate(-cx, -cy);
  c.imageSmoothingEnabled = false;
  c.drawImage(surface, 0, 0);
  const tool = app.tool, plan = app.plan;
  if (tool && tool.under) {
    c.fillStyle = 'rgba(12,24,38,.45)'; c.fillRect(0, 0, W, H);
    under(c, 'pipe', '#4DB8FF'); under(c, 'subway', '#FFB9DE');
  }
  if (tool && tool.kind !== 'tap' && z >= 0.9) {
    c.strokeStyle = 'rgba(20,33,46,.28)'; c.lineWidth = 1 / z; c.beginPath();
    for (let i = 0; i <= N; i++) {
      let [a, b] = topOf(i, 0); c.moveTo(a, b); [a, b] = topOf(i, N); c.lineTo(a, b);
      [a, b] = topOf(0, i); c.moveTo(a, b); [a, b] = topOf(N, i); c.lineTo(a, b);
    }
    c.stroke();
  }
  if (plan) {
    for (const ok of [true, false]) {
      c.beginPath();
      for (const p of plan.tiles) if (p.ok === ok) diamond(c, p.x, p.y);
      c.fillStyle = ok ? 'rgba(255,206,46,.62)' : 'rgba(214,38,30,.60)'; c.fill();
      c.strokeStyle = ok ? '#5B4300' : '#5E0B07'; c.lineWidth = 1.5 / z; c.stroke();
    }
    if (tool.kind === 'point') {
      c.globalAlpha = 0.85; spriteAt(c, tool.img, plan.a.x, plan.a.y, tool.size); c.globalAlpha = 1;
      c.beginPath(); diamond(c, plan.a.x, plan.a.y, tool.size); c.strokeStyle = plan.ok ? '#FFCE2E' : '#D6261E'; c.lineWidth = 3 / z; c.stroke();
    }
  }
  c.restore();
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#10202F'; ctx.fillRect(0, 0, vw, vh);
  scene(ctx, cam.z, cam.x, cam.y, vw / 2, vh / 2);
  for (const fn of painters) fn(ctx);
  if (finger.on && finger.text) tag();
}

// 方式ア: なぞっている間、指の上に数と費用を出す
function tag() {
  ctx.font = '600 14px system-ui, -apple-system, "Hiragino Sans", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(finger.text).width + 18, x = Math.min(vw - w / 2 - 6, Math.max(w / 2 + 6, finger.x)), y = Math.max(inset.top + 18, finger.y - 72);
  ctx.fillStyle = app.plan && !app.plan.ok ? '#B3211A' : '#14212E'; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 13, w, 26, 13); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillText(finger.text, x, y);
}
