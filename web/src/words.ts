// The Japanese texts about edits and tiles. The numbers are those of
// docs/web-port/stage3.md; the names of the tools are in catalog.ts.
import type { Plan, Query, Tool } from './engine';
import { Mark, PlanQuestion, PlanState, Shape } from './engine';
import { Known, LAND_SIDE, SIGN } from './catalog';
import { money } from './dom';

/** Why an edit is not possible: at most 17 characters, for two lines of the bar. */
const REASONS: Record<number, string> = {
  1: '資金が足りません',
  2: '地図の外です',
  3: '斜面には置けません',
  4: '水の上には置けません',
  5: 'ほかの物があります',
  6: '軍の土地です',
  7: 'まだ使えません',
  8: '放射能で汚染された土地です',
  9: '隣の街への道や看板があります',
  10: '変えるものがありません',
  11: 'ここから先へ進めません',
  12: 'この岸には橋を架けられません',
  13: 'この種類の橋は架けられません',
  14: 'ここでは隣の街へつながりません',
  15: '高速道路と道路が直角に並ぶ所だけ',
  16: '滝にだけ置けます',
  17: '隣に線路か地下鉄が要ります',
  18: '陸と水の両方に掛かる所だけ',
  19: '住民が反対しました',
  20: '施設の数が上限です',
  21: 'まっすぐな斜面にだけ掘れます',
  22: 'この山には掘れません',
  23: 'これ以上は変えられません',
  26: '橋が無いと何も置けません',
  27: '橋のデータが壊れています',
};
const NOTHING: Record<number, string> = {
  [Known.demolish]: '壊すものがありません',
  [Known.level]: 'もう平らです',
  [Known.dezone]: '区画がありません',
};
const SIGN_REASONS: Record<number, string> = {
  9: '施設か隣の街への道があります',
  10: '消す看板がありません',
  20: '看板は50枚までです',
};
export function reasonText(reason: number, tool: number): string {
  return (tool === SIGN && SIGN_REASONS[reason]) || (reason === 10 && NOTHING[tool]) || REASONS[reason] || 'ここには置けません';
}

/** What a finished or planned edit leaves out, or who protests. */
export const NOTICES: Record<number, string> = {
  1: '資金の分だけ',
  11: '途中で止まります',
  24: '資金不足で橋なし',
  25: '隣の街へは不可',
};
export const BUILT_NOTICES: Record<number, string> = {
  1: '資金が足りず、途中まで置きました',
  11: '途中で止まりました',
  24: '資金が足りず、橋は架けていません',
  25: '資金が足りず、隣の街へはつないでいません',
  28: '自然保護の人たちが抗議しています',
};
export const REFUSED_BUILD: Record<number, string> = {
  19: '住民の反対で、建てられませんでした。もう一度試せます',
};
export const PLAN_CHANGED = '街が変わったので、予定を計算し直しました';

/** The bar before the first tile. */
const FIRST: Record<number, string> = {
  39: '滝を押す',
  [Known.tunnel]: '山の斜面を押す',
  [Known.ramp]: '高速道路と道路の角を押す',
  [Known.railToSubway]: '線路か地下鉄の隣を押す',
  172: '水辺を押す',
  [Known.level]: '高さの手本にする所を押す',
};
export const firstHint = (tool: Tool): string => FIRST[tool.tool] ?? ['置く所を押す', '始点を押す', '始めの角を押す'][tool.shape]!;
const secondHint = (tool: Tool): string => (tool.shape === Shape.line ? '終点を押すか' : '向かいの角を押すか');
const PULL = '「終」を引く';

/** The cost on a card and beside the name. */
export function priceText(tool: Tool): string {
  // the engine lists $250 for the connection of rail and subway, but takes nothing
  if (tool.cost === 0 || tool.tool === Known.railToSubway) return '無料';
  if (tool.tool === Known.highway) return `${money(tool.cost)}/区間`;
  // one press digs a tunnel of many tiles, and each of them costs
  return tool.shape === Shape.point && tool.tool !== Known.tunnel ? money(tool.cost) : `${money(tool.cost)}/マス`;
}

/** The most that a power plant gives. */
export const outputText = (tool: Tool): string => `${tool.output.toLocaleString('en-US')}MW`;

/** Why the city does not have a tool: on its card, and after a tap. */
export function missingText(tool: Tool, name: string): { short: string; long: string } {
  const rewards = tool.tool >= 60 && tool.tool <= 63;
  if (rewards) return { short: '人口が条件', long: `「${name}」は、人口が増えて条件に届くと建てられます` };
  if (tool.tool >= 65 && tool.tool <= 68) return { short: '条件に未達', long: `「${name}」は、街が大きくなり、発明されると建てられます` };
  if (tool.tool === 42) return { short: '使えません', long: `「${name}」は、発明されるまでと、条例「核施設の禁止」がある間は使えません` };
  return { short: '発明前', long: `「${name}」は、まだ発明されていません。年が進むと使えます` };
}

/** The title, the introduction and the answers of a sheet with a choice. */
export interface Choice {
  title: string;
  note: string;
  name(answer: number): string;
  detail(answer: number): string;
}
const BRIDGES: Record<number, [string, string]> = {
  2: ['土手道', '水の上に土を盛る、安い橋'],
  3: ['跳ね橋', '船が通るときに橋げたが上がります'],
  4: ['つり橋', '塔から綱でつる、大きな橋'],
  5: ['高速道路の橋', 'ふつうの橋'],
  6: ['補強した橋', '丈夫な高速道路の橋'],
  [-2]: ['橋を架けない', '岸までの部分だけを置きます'],
};
export const CHOICES: Record<number, Choice> = {
  [PlanQuestion.bridge]: {
    title: '橋の種類',
    note: '費用は、岸までの部分を含む全体の額です。',
    name: (answer) => BRIDGES[answer]?.[0] ?? '橋',
    detail: (answer) => BRIDGES[answer]?.[1] ?? '',
  },
  [PlanQuestion.connection]: {
    title: '隣の街へつなぐ',
    note: '地図の端まで来ました。費用は全体の額です。',
    name: (answer) => (answer === 1 ? '隣の街へつなぐ' : 'つながない'),
    detail: (answer) => (answer === 1 ? '人と物が行き来できます' : '地図の端で止めます'),
  },
};
/** The bar while a choice is open: what the finger must do. */
export const choiceAction = (plan: Plan): string => (plan.question === PlanQuestion.bridge ? '橋を選ぶ' : '選ぶ');
export const choiceHint = (plan: Plan): string => (plan.question === PlanQuestion.bridge ? '水の上を通ります' : '隣の街の境です');

/** The bar of a plan: what is counted, a note above the funds, and what stops it. */
export interface PlanText {
  title: string;
  count: string;
  cost: string;
  /** The first line; `rest` is the second. */
  note: string;
  rest: string;
  bad: boolean;
  /** The text of the main button, and whether it works. */
  action: string;
  ready: boolean;
}

export function planText(plan: Plan, tool: Tool, name: string, facts: { funds: number; single: boolean; limited: boolean; answered: string; underground: boolean }): PlanText {
  const { funds, single, limited, answered } = facts;
  const open = tool.shape !== Shape.point && single;
  const title = facts.underground && tool.tool === Known.demolish ? `${name}(地下)` : name;
  const tiles = plan.placed;
  const count = tool.shape === Shape.point ? '' : tool.tool === Known.highway ? `${tiles / 4}区間` : `${tiles}マス`;
  const text = { title, count, cost: money(plan.cost), note: '', rest: '', bad: false, action: '確定', ready: plan.state === PlanState.ready };

  if (plan.state === PlanState.refused) {
    // the first tile may be a road that is there already, or a corner on a building
    const hint = open && (tool.shape === Shape.area || plan.reason === 10 || plan.reason === 11);
    const cost = plan.reason === 1 ? text.cost : '';
    if (hint) return { ...text, count: '', cost, note: secondHint(tool), rest: PULL };
    return { ...text, count: '', cost, note: reasonText(plan.reason, tool.tool), bad: true };
  }
  if (plan.state === PlanState.question) {
    const costs = plan.options.filter(({ answer }) => answer > 0).map((option) => option.cost);
    return { ...text, count: '', cost: `${money(Math.min(...costs))}〜`, note: choiceHint(plan), rest: `残り ${money(funds)}`, action: choiceAction(plan), ready: true };
  }
  if (open && !answered) return { ...text, note: secondHint(tool), rest: PULL };

  const refused = plan.tiles.some(({ mark, reason }) => mark === Mark.refused && reason !== 10);
  if (tool.tool === Known.tunnel) text.note = `出口まで${plan.tiles.length}マス`;
  else if (answered) text.note = answered;
  else if (plan.span > 0) text.note = `橋 ${plan.span}マスを含む`;
  else if (NOTICES[plan.notice]) text.note = NOTICES[plan.notice]!;
  else if (limited) text.note = `一度に${LAND_SIDE}マスまで`;
  else if (refused) text.note = '赤は対象外';
  else if (plan.affected > 0) text.note = '橙も変わります';
  else if (plan.residents > 0) text.note = '反対の見込みあり';
  return { ...text, rest: `残り ${money(funds - plan.cost)}` };
}

// ---- queries ----

/** The building that opens the table of the land. */
export const CITY_HALL = 208;
export const LAND_PAGE = {
  title: '土地利用の割合',
  heads: ['用途', 'マスの数', '割合'],
  /** In the order of `Engine.landUse`. */
  uses: ['交通', '電気', '水道', '住宅', '商業', '工業', '港・空港', '教育', '警察・消防・病院', '公園・娯楽', '居住塔'],
  note: '割合は、この表のマスの合計に対する値です。小数点以下は切り捨てます。建設中と空きの建物は数えません。',
};

const ZONES = ['', '住宅 低密度', '住宅 高密度', '商業 低密度', '商業 高密度', '工業 低密度', '工業 高密度', '軍の基地', '空港', '港'];
const GROUND = ['', '空き地', '真水', '海水', 'ヨット'];
const LEVELS = ['なし', '低い', '中くらい', '高い', '非常に高い'];
const THINGS = ['', '飛行機', 'ヘリコプター', '貨物船', 'ブルドーザー', '怪獣', '爆発', '警察', '消防', 'ヨット', '列車', '列車', '地下鉄', '地下鉄', '軍', '竜巻', '人'];
const GRADES = ['F', 'D-', 'D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A-', 'A', 'A+'];
export const SPORTS = ['アメフト', '野球', 'サッカー', 'クリケット', 'ラグビー'];

/** The names up to a building number, the number not included. */
const NAMES_BELOW: [number, string][] = [
  [5, 'がれき'],
  [6, '放射性廃棄物'],
  [13, '木'],
  [14, '小さな公園'],
  [29, '電線'],
  [44, '道路'],
  [63, '線路'],
  [67, 'トンネルの入口'],
  [69, '道路と電線'],
  [71, '踏切'],
  [73, '線路と電線'],
  [81, '高速道路'],
  [86, 'つり橋'],
  [90, '橋'],
  [92, '線路の橋'],
  [93, '電線'],
  [97, '高速の出入口'],
  [106, '高速道路'],
  [108, '高速道路の橋'],
  [112, '地上と地下の接続'],
  [116, '質素な住宅'],
  [120, '中流の住宅'],
  [124, '高級住宅'],
];
/** The names from building number 124 on. */
// prettier-ignore
const NAMES = [
  'ガソリンスタンド', '小さな宿', 'コンビニエンスストア', 'ガソリンスタンド', '小さな事務所', '事務所', '倉庫', 'おもちゃ屋',
  '倉庫', '薬品の貯蔵所', '倉庫', '工業用の変電所', '建設中', '建設中', '空き家', '空き家',
  '安いアパート', 'アパート', 'アパート', '良いアパート', '良いアパート', '分譲マンション', '分譲マンション', '分譲マンション',
  'ショッピングセンター', '食料品店', '事務所ビル', 'リゾートホテル', '事務所ビル', '事務所と店', '事務所ビル', '事務所ビル',
  '事務所ビル', '事務所ビル', '倉庫', '化学工場', '工場', '工場', '工場', '工場',
  '工場', '工場', '建設中', '建設中', '建設中', '建設中', '空きビル', '空きビル',
  '空きビル', '空きビル', '大きなアパート', '大きなアパート', '分譲マンション', '分譲マンション', 'オフィスパーク', '高層の事務所ビル',
  '小さな商店街', '劇場', 'ドライブインシアター', '高層の事務所ビル', '高層の事務所ビル', '駐車場', '歴史のある事務所ビル', '会社の本社',
  '化学工場', '大きな工場', '工業の機械', '工場', '大きな倉庫', '倉庫', '建設中', '建設中',
  '空きビル', '空きビル', '水力発電所', '水力発電所', '風力発電所', 'ガス発電所', '石油発電所', '原子力発電所',
  '太陽光発電所', 'マイクロ波発電所', '核融合発電所', '石炭発電所', '市役所', '病院', '警察署', '消防署',
  '博物館', '大きな公園', '学校', '競技場', '刑務所', '大学', '動物園', '記念像',
  'ポンプ', '滑走路', '滑走路', '桟橋', 'クレーン', '管制塔', '管制塔', '倉庫',
  '建物', '建物', '駐機場', '戦闘機', '格納庫', '地下鉄の駅', 'レーダー', '給水塔',
  'バス停', '駅', '駐車場', '駐車場', '荷物の積み場', '秘密の施設', '貨物の置き場', '市長の家',
  '浄水場', '図書館', '格納庫', '教会', 'ヨット港', 'ミサイル基地', '海水淡水化施設', '居住塔 プリマス型',
  '居住塔 森林型', '居住塔 ダルコ型', '居住塔 打ち上げ型', 'ラマ・ドーム',
];

export const buildingName = (building: number): string => NAMES[building - 124] ?? NAMES_BELOW.find(([end]) => building < end)?.[1] ?? '住宅';

export function placeName({ building, ground, zone }: Query): string {
  if (building > 0) return buildingName(building);
  return ground === 1 && zone > 0 ? '空いている区画' : GROUND[ground] || '空き地';
}

const count = (value: number, unit = ''): string => `${value.toLocaleString('en-US')}${unit}`;
const year = (value: number): string => `${value}年`;
const grade = (value: number): string => GRADES[value] ?? '';
const cost = (value: number): string => `年に ${money(value)}`;

type Rows = [string, string][];
/** The lines of a facility by type, from its statistics 0 to 3. */
const FACILITIES: Record<number, (a: number, b: number, c: number, d: number) => Rows> = {
  1: (age, most, load) => [['最大出力', count(most, 'MW')], ['稼働率', `${load}%`], ['古さ', `${age}年(寿命50年)`]],
  2: (_, staff, built) => [['職員', count(staff, '人')], ['建てた年', year(built)]],
  3: (rate, patients, doctors, price) => [['患者', `${count(patients)} / 1,000人`], ['医師', count(doctors, '人')], ['評価', grade(rate)], ['費用', cost(price)]],
  4: (price, officers, crimes, arrests) => [['警官', count(officers, '人')], ['犯罪の届け出', count(crimes, '件')], ['逮捕', count(arrests, '件')], ['費用', cost(price)]],
  5: (price, staff, engines, minutes) => [['消防士', count(staff, '人')], ['消防車', count(engines, '台')], ['到着まで', count(minutes, '分')], ['費用', cost(price)]],
  6: (rate, pupils, teachers, price) => [['生徒', `${count(pupils)} / 1,500人`], ['教員', count(teachers, '人')], ['評価', grade(rate)], ['費用', cost(price)]],
  7: (wins, visitors, sport) => [
    ['観客', `${count(visitors)} / 25,000人`],
    ['競技', SPORTS[sport] ?? ''],
    ['成績', wins > 0 ? `${wins}勝${40 - wins}敗` : ''],
  ],
  8: (escapes, inmates, guards, load) => [['受刑者', `${count(inmates)} / 10,000人`], ['看守', count(guards, '人')], ['脱走', count(escapes, '件')], ['混み具合', `${load}%`]],
  9: (rate, students, teachers, price) => [['学生', `${count(students)} / 5,000人`], ['教員', count(teachers, '人')], ['評価', grade(rate)], ['費用', cost(price)]],
  10: (others, peru, andes, alpacas) => [['ペルーのラマ', count(peru, '頭')], ['アンデスのラマ', count(andes, '頭')], ['アルパカ', count(alpacas, '頭')], ['ほかのラクダ類', count(others, '頭')]],
  11: (_, built, pigeons) => [['建てた年', year(built)], ['止まっているハト', count(pigeons, '羽')]],
  12: (stops, built, approval, staff) => [['支持率', `${approval}%`], ['建てた年', year(built)], ['職員', count(staff, '人')], ['ドアストッパー', count(stops, '個')]],
  13: (_, dirty, clean) => [['未処理の水', count(dirty * 1000, '立方フィート')], ['処理した水', count(clean * 1000, '立方フィート')]],
  14: (load, salt, staff) => [['稼働率', `${load}%`], ['取り除いた塩', count(salt, 'トン')], ['職員', count(staff, '人')]],
  15: (rate, room, residents, built) => [['定員', count(room * 1000, '人')], ['住民', count(residents, '人')], ['建てた年', year(built)], ['状態の評価', grade(rate)]],
  16: (weddings, visitors, llamas, complaints) => [['結婚式', count(weddings, '件')], ['来客', count(visitors, '人')], ['ラマの目撃', count(llamas, '件')], ['苦情', count(complaints, '件')]],
  17: (_, stops, buses, riders) => [['市内のバス停', count(stops)], ['バス', count(buses, '台')], ['1日の乗客', count(riders, '人')]],
  18: (_, stops, __, riders) => [['市内の駅', count(stops)], ['1日の乗客', count(riders, '人')]],
  19: (_, stops, __, riders) => [['市内の地下鉄の駅', count(stops)], ['1日の乗客', count(riders, '人')]],
  20: (_, mills, most) => [['市内の風力発電所', count(mills)], ['合計の最大出力', count(most, 'MW')]],
  21: (_, dams, most) => [['市内の水力発電所', count(dams)], ['合計の最大出力', count(most, 'MW')]],
  22: (_, visitors, acres, staff) => [['市内の昨年の来場者', count(visitors, '人')], ['市内の広さ', count(acres, 'エーカー')], ['職員', count(staff, '人')]],
  23: (_, visitors, items) => [['市内の昨年の来場者', count(visitors, '人')], ['展示物', count(items, '点')]],
  24: (rate, visitors, books) => [['市内の来館者', count(visitors, '人')], ['本', count(books, '冊')], ['評価', grade(rate)]],
  25: (_, boats) => [['市内の船', count(boats, '隻')]],
};

function undergroundName(tile: number): string {
  if (tile === 0) return '';
  if (tile <= 15) return '地下鉄';
  if (tile <= 30) return '水道管';
  if (tile <= 32) return '地下鉄と水道管';
  return tile === 34 ? 'ミサイル基地' : tile === 35 ? '地下鉄の駅' : '';
}

/** The lines of a query. A value that the tile does not have gives no line. */
export function queryRows(query: Query): Rows {
  const rows: Rows = [];
  if (query.facility) rows.push(...(FACILITIES[query.facilityType]?.(query.stat0, query.stat1, query.stat2, query.stat3) ?? []));
  else {
    rows.push(['区画', ZONES[query.zone] ?? '']);
    if (query.showsTraffic) rows.push(['交通量', `毎分 ${count(query.traffic, '台')}`]);
    if (query.showsLandValue) rows.push(['地価', `${money(query.landValue * 1000)}/エーカー`]);
    // nobody lives on water
    if (!query.isDepth) rows.push(['犯罪', LEVELS[query.crimeLevel]!]);
    rows.push(['公害', LEVELS[query.pollutionLevel]!]);
    rows.push([query.isDepth ? '水深' : '高さ', count(query.altitude, 'フィート')]);
  }
  if (query.showsUtilities) rows.push(['電気', query.powered ? '来ている' : '来ていない'], ['水道', query.watered ? '来ている' : '来ていない']);
  if (query.waterGallons >= 0) rows.push([query.building === 220 ? '1か月の水の量' : '貯水量', count(query.waterGallons, 'ガロン')]);
  rows.push(['地下', undergroundName(query.undergroundTile)], ['動くもの', THINGS[query.thing] ?? '']);
  return rows.filter(([, value]) => value !== '');
}
