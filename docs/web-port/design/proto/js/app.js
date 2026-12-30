// 3つの案が共有する状態
const listeners = {};
export const on = (name, fn) => { (listeners[name] ||= []).push(fn); };
export const emit = (name, value) => { for (const fn of listeners[name] || []) fn(value); };

export const app = {
  layout: 1,        // 1〜3
  mode: 'trace',    // trace=方式ア、confirm=方式イ
  side: 'right',    // 案3の道具の列の位置
  loupe: true,      // 指の上に出す拡大図
  tool: null,       // 選んでいる道具
  hand: false,      // 方式アで、道具を選んだまま1本指で地図を動かす
  plan: null,       // 建設の予定
  funds: 48250,
  speed: 2,
  lastSpeed: 2,
  day: 0,
  recent: ['road', 'r_light', 'wires', 'coal'],
  lastOf: {},       // まとまりごとに最後に選んだ道具(案3)
};

const KEY = 'oldcity-proto';
export function load() {
  try { Object.assign(app, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* 保存できなくても動く */ }
}
export function save() {
  const { mode, side, loupe } = app;
  try { localStorage.setItem(KEY, JSON.stringify({ mode, side, loupe })); } catch { /* 同上 */ }
}
export const money = (n) => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
