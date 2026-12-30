// 情報の画面。数字は仮のもの。
import { app, on, emit, money } from './app.js';
import { h, btn, openSheet, closeSheet, toggleRow, pickTool } from './ui.js';
import { icon } from './icons.js';
import { INFOS, TOOL } from './catalog.js';
import { N, cells, cell, idx } from './world.js';
import { cam, lookAt, redraw } from './view.js';
import { srcOf } from './sprites.js';

const POP = 23480;
export const population = POP.toLocaleString('en-US');

const state = {
  tax: [['住宅', 7, 2350], ['商業', 7, 1140], ['工業', 7, 980]],
  fund: [['警察', 100, 3600], ['消防', 100, 2100], ['保健・福祉', 100, 2400], ['教育', 100, 4300], ['道路・交通', 100, 5200]],
};
function stepper(row, unit, min, max, by, refresh) {
  const el = h('div', 'step-row'), out = h('output'), amt = h('span', 'amt');
  const set = () => { out.textContent = `${row[1]}${unit}`; amt.textContent = money(row[2] * row[1] / (unit === '%' && max === 20 ? 1 : 100)); };
  const go = (d) => { row[1] = Math.min(max, Math.max(min, row[1] + d)); set(); refresh(); };
  el.append(h('span', 'name', row[0]), btn('icon-btn line', icon('minus', 20), `${row[0]}を下げる`, () => go(-by)), out, btn('icon-btn line', icon('plus', 20), `${row[0]}を上げる`, () => go(by)), amt);
  set(); return el;
}
function budget() {
  const el = h('div', 'stack'), sum = h('div', 'sums');
  const refresh = () => {
    const inc = state.tax.reduce((s, r) => s + r[1] * r[2], 0) + 1200, out = state.fund.reduce((s, r) => s + r[1] / 100 * r[2], 0) + 1500;
    sum.innerHTML = `<div><span>今の資金</span><b>${money(app.funds)}</b></div><div><span>年の収支</span><b class="${inc - out < 0 ? 'neg' : 'pos'}">${inc - out < 0 ? '' : '+'}${money(inc - out)}</b></div><div><span>年末の見込み</span><b>${money(app.funds + (inc - out) / 2)}</b></div>`;
  };
  el.append(sum, h('h3', '', '税率(年の収入)'), ...state.tax.map((r) => stepper(r, '%', 0, 20, 1, refresh)));
  el.append(h('h3', '', '予算の割合(年の支出)'), ...state.fund.map((r) => stepper(r, '%', 0, 100, 10, refresh)));
  el.append(h('h3', '', 'そのほか'), h('div', 'kv', '<span>条例</span><b>+$1,200</b>'), h('div', 'kv', '<span>市債の返済</span><b>-$1,500</b>'));
  refresh(); return el;
}

const SERIES = [['街の人口', '#14212E'], ['住宅', '#1B7F3B'], ['商業', '#1F5FD0'], ['工業', '#9A6B00'], ['交通量'], ['公害'], ['地価'], ['犯罪'], ['電力の割合'], ['水道の割合'], ['健康'], ['教育'], ['失業'], ['国の生産'], ['国の人口'], ['金利']];
const EXTRA = ['#B3211A', '#6A4BB0', '#0A7C86', '#8A3E12'];
function graph() {
  const el = h('div', 'stack'), box = h('div', 'chart'), chips = h('div', 'chips'), spans = h('div', 'seg'), sel = new Set([0, 1, 2, 3]);
  let span = 0;
  const at = (s, i) => { const k = i / 40; return 0.08 + 0.75 * (0.25 + 0.05 * s) * (1 + Math.sin(s * 2.1 + i / (5 + s % 4))) / 2 + (s < 4 ? k * (0.72 - s * 0.15) * (0.7 + 0.1 * span) : 0.1 + (s % 5) * 0.08); };
  const drawIt = () => {
    const w = 340, hh = 190; let k = 0; const ends = [];
    const lines = [...sel].map((s) => {
      const col = SERIES[s][1] || EXTRA[k++ % 4], y = (i) => hh - 22 - at(s, i) * (hh - 34);
      ends.push([y(40), SERIES[s][0], col]);
      return `<polyline points="${Array.from({ length: 41 }, (_, i) => `${6 + i * 6.3},${y(i).toFixed(1)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="2"/>`;
    }).join('');
    ends.sort((a, b) => a[0] - b[0]); for (let i = 1; i < ends.length; i++) ends[i][0] = Math.max(ends[i][0], ends[i - 1][0] + 14);
    const over = Math.max(0, (ends.at(-1)?.[0] || 0) - (hh - 24));
    box.innerHTML = `<svg viewBox="0 0 ${w} ${hh}" role="img" aria-label="選んだ項目の推移(仮の数字)">${[0, 1, 2, 3].map((i) => `<path d="M6 ${12 + i * 52}h252" stroke="#D5DDE5"/>`).join('')}${lines}${ends.map(([y, t, c]) => `<text x="264" y="${y - over + 4}" font-size="12" font-weight="600" fill="${c}">${t}</text>`).join('')}<text x="6" y="${hh - 4}" font-size="12" fill="#4A5A69">${['1年前', '10年前', '100年前'][span]}</text><text x="258" y="${hh - 4}" font-size="12" text-anchor="end" fill="#4A5A69">今</text></svg>`;
    spans.replaceChildren(...['1年', '10年', '100年'].map((t, i) => btn(i === span ? 'on' : '', t, '', () => { span = i; drawIt(); })));
    chips.replaceChildren(...SERIES.map(([n], i) => btn(`chip${sel.has(i) ? ' on' : ''}`, n, '', () => { if (sel.has(i)) sel.delete(i); else { sel.add(i); if (sel.size > 6) sel.delete([...sel][0]); } drawIt(); })));
  };
  drawIt(); el.append(spans, box, h('h3', '', '表示する項目(16個から6個まで)'), chips); return el;
}

const MAPS = ['街並み', '区画', '道路と線路', '電気', '水道', '人口密度', '犯罪', '公害', '地価', '消防'];
const ZCOL = ['', '#7CC48A', '#1B7F3B', '#8DB4F2', '#1F5FD0', '#E2C667', '#9A6B00', '', '#9B7AD6', '#D68A5A'];
function mapColor(mode, x, y) {
  const c = cells[idx(x, y)], heat = (cx, cy, r) => Math.max(0, 1 - Math.hypot(x - cx, y - cy) / r);
  if (c.water) return '#2F62D9';
  if (mode === 1) return c.zone ? ZCOL[c.zone] : '#E7DFC6';
  if (mode === 2) return c.road ? '#14212E' : c.rail ? '#B3211A' : '#E7DFC6';
  if (mode === 3) return c.b || c.wire ? '#E0A800' : '#E7DFC6';
  if (mode === 4) return c.pipe || (c.b && x < 27) ? '#1F8FE0' : '#E7DFC6';
  if (mode >= 5) { const [a, b, r] = [[20, 18, 22], [17, 26, 18], [18, 44, 24], [26, 14, 24], [21, 23, 16]][mode - 5]; return `rgb(${[231, 223, 198].map((v, i) => Math.round(v + ([150, 30, 40][i] - v) * heat(a, b, r))).join()})`; }
  return c.road ? '#5A6672' : c.b ? '#B3211A' : c.zone ? ZCOL[c.zone] : c.tree ? '#3E7D35' : '#B39A55';
}
function map() {
  const el = h('div', 'stack'), cv = h('canvas', 'mini', '', { width: 520, height: 268, 'aria-label': '街の全体図。押した所へ移動する' }), chips = h('div', 'chips');
  let mode = 0; const g = cv.getContext('2d');
  const drawIt = () => {
    g.clearRect(0, 0, 520, 268);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { g.fillStyle = mapColor(mode, x, y); const a = 260 + (x - y) * 4, b = 6 + (x + y) * 2; g.beginPath(); g.moveTo(a, b); g.lineTo(a + 4.4, b + 2.2); g.lineTo(a, b + 4.4); g.lineTo(a - 4.4, b + 2.2); g.fill(); }
    const px = 260 + (cam.x - N * 16) / 4, py = 6 + (cam.y - 240) / 4, w = innerWidth / cam.z / 4, hh = innerHeight / cam.z / 4;
    g.strokeStyle = '#14212E'; g.lineWidth = 5; g.strokeRect(px - w / 2, py - hh / 2, w, hh); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.strokeRect(px - w / 2, py - hh / 2, w, hh);
    chips.replaceChildren(...MAPS.map((t, i) => btn(`chip${i === mode ? ' on' : ''}`, t, '', () => { mode = i; drawIt(); })));
  };
  cv.addEventListener('click', (e) => { const r = cv.getBoundingClientRect(), u = ((e.clientX - r.left) / r.width * 520 - 260) / 4, v = ((e.clientY - r.top) / r.height * 268 - 6) / 2; closeSheet(); lookAt(Math.min(N, Math.max(0, (u + v) / 2)), Math.min(N, Math.max(0, (v - u) / 2))); });
  drawIt(); el.append(cv, h('p', 'note', '押した所へ移動します。'), chips); return el;
}

const LAWS = [
  ['財政', [['売上税', '+$820'], ['所得税', '+$640'], ['公認の賭博', '+$410'], ['駐車違反の罰金', '+$180']]],
  ['安全と健康', [['消防団', '-$90'], ['公共の場の禁煙', '-$60'], ['無料の診療所', '-$320'], ['少年スポーツ', '-$110']]],
  ['教育', [['読書運動', '-$140'], ['薬物対策', '-$150'], ['救命講習', '-$70'], ['近所の見回り', '-$80']]],
  ['宣伝', [['観光の宣伝', '-$260'], ['企業誘致の宣伝', '-$240'], ['街の美化', '-$200'], ['年に1度の祭り', '-$160']]],
  ['そのほか', [['省エネルギー', '-$190'], ['核のない街', '$0'], ['困窮者の宿泊所', '-$230'], ['公害の規制', '-$210']]],
];
const lawsOn = new Set(['売上税', '消防団', '読書運動']);
function ordinance() {
  const el = h('div', 'stack');
  for (const [title, list] of LAWS) { el.append(h('h3', '', title)); for (const [n, v] of list) el.append(toggleRow(n, `年に ${v}`, lawsOn.has(n), (x) => (x ? lawsOn.add(n) : lawsOn.delete(n)))); }
  return el;
}
const barList = (rows, unit = '%') => h('div', 'barlist', rows.map(([n, v]) => `<div><span>${n}</span><i style="--v:${v / Math.max(...rows.map((r) => r[1]))}"></i><b>${v}${unit}</b></div>`).join(''));
function simple(...parts) { const el = h('div', 'stack'); for (const p of parts) el.append(typeof p === 'string' ? h('h3', '', p) : p); return el; }
const DISASTERS = ['火災', '洪水', '航空機の墜落', '竜巻', '地震', '怪獣', '台風', '暴動'];
const BODY = {
  budget, graph, map, ordinance,
  population: () => simple('年齢ごとの人口', barList([['0〜9歳', 14], ['10〜19歳', 13], ['20〜29歳', 19], ['30〜39歳', 18], ['40〜49歳', 14], ['50〜59歳', 11], ['60歳以上', 11]]), '街の平均', h('div', 'kv', '<span>平均寿命</span><b>62歳</b>'), h('div', 'kv', '<span>教育の指数</span><b>88</b>')),
  industry: () => simple('産業の内訳', barList([['鉄鋼', 16], ['繊維', 12], ['石油化学', 11], ['食品', 18], ['建設', 14], ['自動車', 9], ['航空宇宙', 4], ['金融', 6], ['報道', 5], ['電子', 3], ['観光', 2]])),
  neighbors: () => simple('近隣の街の人口', barList([['この街', 23480], ['北の街', 31200], ['東の街', 18900], ['南の街', 12400], ['西の街', 27600]], '')),
  news: () => { const el = simple(h('article', 'news', '<h4>住宅の需要が高まる</h4><p>川の西側で空き家が減り、新しい住宅の区画を求める声が増えている。</p><h4>川の東に橋はまだか</h4><p>東の森へ渡る手段がなく、開発は進んでいない。</p>')); el.append(toggleRow('新聞の定期購読', '毎年届く', true, () => {}), toggleRow('号外', '大きな出来事のときに届く', false, () => {})); return el; },
  disaster: () => { const el = simple('起こす災害を選ぶ'); const grid = h('div', 'grid2'); for (const d of DISASTERS) grid.append(btn('ghost', d, '', () => emit('toast', `「${d}」は、この見本では起きません`))); el.append(grid, toggleRow('災害を起こさない', '', false, () => {})); return el; },
  dispatch: () => { const el = simple(h('p', 'note', '災害のときに、向かわせる隊を選んで地図を押します。')); const grid = h('div', 'grid2'); for (const d of ['d_police', 'd_fire', 'd_military', 'd_recall']) grid.append(btn('ghost', TOOL[d].name, '', () => { closeSheet(); pickTool(d); })); el.append(grid); return el; },
  view: () => { const el = simple('重ねて見る情報'); const chips = h('div', 'chips'); const items = ['なし', '地下', '人口密度', '成長', '交通量', '公害', '犯罪', '警察の力', '消防の力', '地価', '水道', '電気', '高さ', '区画']; const go = (k) => chips.replaceChildren(...items.map((t, i) => btn(`chip${i === k ? ' on' : ''}`, t, '', () => go(i)))); go(0); el.append(chips, h('h3', '', '表示するもの'), ...['建物', '道路と線路', '水面', '木', '看板', '乗り物'].map((t) => toggleRow(t, '', true, () => {}))); return el; },
  file: () => { const el = simple('街'); const grid = h('div', 'grid2'); for (const d of ['新しい街', '街を開く', '保存', '名前の変更']) grid.append(btn('ghost', d, '', () => emit('toast', `「${d}」は、この見本では動きません`))); el.append(grid, h('h3', '', '設定'), toggleRow('自動で予算を決める', '年末に予算の画面を出さない', false, () => {}), toggleRow('出来事の場所へ移動する', '', true, () => {}), toggleRow('効果音', '', true, () => {})); return el; },
};
export function openInfo(id, opts = {}) {
  const info = INFOS.find((i) => i.id === id);
  openSheet({ key: `info:${id}`, title: info.name, body: BODY[id](), tall: true, ...opts });
}
export function infoGrid(pick) {
  const el = h('div', 'info-grid');
  for (const i of INFOS) el.append(btn('info-item', `${icon(i.icon, 26)}<span>${i.name}</span>`, '', () => pick(i.id)));
  return el;
}

// 問い合わせ
const ZN = ['区画なし', '住宅 低密度', '住宅 高密度', '商業 低密度', '商業 高密度', '工業 低密度', '工業 高密度', '', '空港', '港'];
on('query', ({ x, y }) => {
  const c = cell(x, y); let name = '空き地', img = 1256;
  if (c.water) { name = '水面'; img = 1270; } else if (c.b) { const t = Object.values(TOOL).find((k) => k.img === c.b.id && k.kind === 'point'); name = t ? t.name : '建物'; img = c.b.id; }
  else if (c.road) { name = '道路'; img = 1029; } else if (c.rail) { name = '線路'; img = 1044; } else if (c.wire) { name = '電線'; img = 1014; } else if (c.rubble) { name = 'がれき'; img = 1001; } else if (c.tree) { name = '木'; img = 1005 + c.tree; } else if (c.zone) { name = '空いている区画'; img = 1290 + c.zone; }
  const body = h('div', 'query', `<div class="query-art"><img class="art" src="${srcOf(img)}" alt="" style="--a:84px"></div><div><div class="kv"><span>区画</span><b>${ZN[c.zone] || 'なし'}</b></div><div class="kv"><span>地価</span><b>$${3 + ((x * 7 + y * 3) % 9)},000</b></div><div class="kv"><span>電気</span><b>${c.b || c.wire ? '来ている' : '来ていない'}</b></div><div class="kv"><span>水道</span><b>${c.b && x < 27 ? '来ている' : '来ていない'}</b></div><div class="kv"><span>犯罪と公害</span><b>${['少ない', 'ふつう', '多い'][(x + y) % 3]}</b></div></div>`);
  openSheet({ key: 'query', title: name, body });
  redraw();
});
