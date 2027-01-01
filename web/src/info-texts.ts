// The Japanese texts of the info sheet, the questions of the city, the disasters
// and the news. The numbers are those of docs/web-port/stage4.md.
import type { BudgetItemName } from './engine';

export const INFO_TITLES = {
  budget: '予算',
  ordinances: '条例',
  bonds: '公債',
  graphs: 'グラフ',
  maps: '地図',
  population: '人口',
  industries: '産業',
  neighbors: '隣の街',
  disasters: '災害',
  news: '知らせ',
};
export const SHOW_PLACE = '場所を見る';
export const CANCEL = 'やめる';

export const WANTED = '市民が求めているもの: ';
/** `status().advice`. The warnings of the weather, 17 to 19, are no wishes. */
export const ADVICE: Record<number, string> = {
  1: '発電所',
  2: '道路と線路',
  3: '警察署',
  4: '消防署',
  5: '水道',
  6: '病院',
  7: '学校',
  8: '港',
  9: '空港',
  10: '動物園',
  11: '競技場',
  12: 'ヨット港',
  13: '公園',
  14: '工業のための隣の街への道',
  15: '商業のための隣の街への道',
};

// ---- budget ----

export const BUDGET = {
  /** The button on the status bar. */
  ofFunds: '予算を開く。資金',
  funds: '今の資金',
  settled: '年末の資金の見込み',
  settledYearEnd: '決算のあとの資金',
  yearToDate: '今年の実績',
  estimate: '今年の見込み',
  taxes: '税',
  services: '警察・消防・病院・教育',
  network: '交通の維持',
  others: 'そのほか',
  empty: (count: number): string => `今は費用のかからない項目(${count})`,
  automatic: '予算を自動で決める',
  automaticNote: '入れると、毎年、今の率のまま続けます',
  settlement: '収入と支出は、年末の決算でまとめて資金に入ります。',
  apply: 'この率にする',
  applied: '率を変えました。次の月から効きます',
  revert: '元の率に戻す',
  title: (year: number): string => `${year}年の予算`,
  asked: '予算を決めるまで、時間は止まっています。',
  goOn: 'この予算で進める',
  less: 'を下げる',
  more: 'を上げる',
  /** Between the last month and the settlement the date can be in the new year: say which one. */
  yearToDateOf: (year: number): string => `${year}年の実績`,
  estimateOf: (year: number): string => `${year}年の見込み`,
  inYear: (amount: string, year: number): string => `${year ? `${year}年` : '今年'} ${amount}`,
};
export const BUDGET_NAMES: Record<BudgetItemName, string> = {
  homesTax: '住宅の税',
  commerceTax: '商業の税',
  industryTax: '工業の税',
  ordinances: '条例',
  bonds: '公債の利子',
  police: '警察',
  fire: '消防',
  health: '病院',
  schools: '学校',
  colleges: '大学',
  roads: '道路',
  highways: '高速道路',
  bridges: '橋',
  rails: '線路',
  subways: '地下鉄',
  tunnels: 'トンネル',
};

/** The twelve months of one item. */
export const MONTHS_PAGE = {
  hint: '項目の名前を押すと、12か月の表が出ます。',
  title: (name: string): string => `${name}の12か月`,
  link: '12か月の表',
  monthHead: '月',
  month: (month: number): string => `${month}月`,
  taxed: '対象の数',
  facilities: '施設の数',
  tiles: 'マスの数',
  rate: '率',
  amount: '額',
  sum: '1月からの計',
  ahead: 'ここから見込み',
  note: '見込みの月は、今の状態が続くとして計算した額です。',
};

// ---- ordinances ----

export const ORDINANCES_PAGE = {
  yearly: '年の合計',
  perYear: (amount: string): string => `年 ${amount}`,
};
/** The names by number, four for each group. */
export const ORDINANCE_GROUPS: [string, string[]][] = [
  ['収入', ['売上への税', '所得への税', '賭博の許可', '駐車違反の罰金']],
  ['安全と健康', ['住民の消防団', '公共の場所の禁煙', '無料の診療所', '子どもの運動の支援']],
  ['教育と予防', ['読書の推進', '薬物の防止', '心肺蘇生の講習', '近所の見回り']],
  ['宣伝と催し', ['観光の宣伝', '企業の誘致', '街の美化', '年1回の祭り']],
  ['そのほか', ['省エネの推進', '核施設の禁止', '家の無い人の宿泊所', '公害の規制']],
];
export const ordinanceName = (ordinance: number): string => ORDINANCE_GROUPS[Math.floor(ordinance / 4)]?.[1][ordinance % 4] ?? '';

// ---- bonds ----

export const BONDS_PAGE = {
  count: '出している公債',
  counted: (count: number): string => `${count}個`,
  owed: '借りている額',
  averageRate: '平均の利率(年)',
  yearlyInterest: '1年の利子',
  offeredRate: '次に出す公債の利率(年)',
  credit: '都市の信用',
  /** 1 is the best, and 7 the worst. */
  rated: (place: number): string => `7段階の${place}`,
  cityValue: '都市の価値',
  creditNote: '信用は1が最もよく、7になると公債を出せません。都市の価値に比べて、借りている額が多いほど7に近づきます。',
  each: '公債ごとの利率(古い順)',
  issue: (amount: string): string => `公債を1つ出す(+${amount})`,
  issueQuestion: (amount: string, rate: number, interest: string): string => `${amount} を借ります。利率は年 ${rate}%、利子は1年に ${interest} です。`,
  issueAnswer: '出す',
  issued: '公債を1つ出しました',
  repay: (amount: string): string => `公債を1つ返す(-${amount})`,
  repayQuestion: (amount: string): string => `いちばん古い公債を返します。資金から ${amount} を払います。`,
  repayAnswer: '返す',
  repaid: '公債を1つ返しました',
  refused: { 1: '都市の信用が足りないので、出せません', 2: '公債は50個までです', 3: '返す公債がありません', 4: '資金が足りないので、返せません' } as Record<number, string>,
  otherwise: '今はできません',
};

// ---- questions ----

export const ANSWER_FIRST = '先に、上の質問に答えてください';
export const QUESTIONS = {
  stopped: '答えるまで、時間は止まっています。',
  stoppedNotice: '閉じるまで、時間は止まっています。',
  offer: '軍の基地の申し出',
  offerText: '軍が、この都市に基地を置くことを申し出ています。受けると、基地の種類と場所は軍が決めます。',
  population: '人口',
  accept: '受ける',
  decline: '断る',
  result: '軍の基地',
  bases: {
    1: '基地に合う土地が無いので、基地は建ちません。',
    2: '陸軍の基地の場所が決まりました。',
    3: '空軍の基地の場所が決まりました。',
    4: '海軍の基地の場所が決まりました。',
    5: 'ミサイルの基地の場所が決まりました。',
  } as Record<number, string>,
  close: '閉じる',
  end: '都市の終わり',
  ends: {
    1: '資金が -$100,000 を下回り、破産しました。この都市の時間は、もう進みません。',
    2: 'シナリオの目標を達成しました。',
    3: 'シナリオの目標を達成できませんでした。',
  } as Record<number, string>,
  funds: '資金',
  toMenu: 'メニューを開く',
  toMap: '地図に戻る',
  ended: 'この都市は終わっています。時間は進みません',
};

// ---- disasters ----

/** The name of each disaster, what is told when it starts, and when it ends. */
const DISASTERS: Record<number, [string, string, string?]> = {
  1: ['火災', '火災が起きました'],
  2: ['洪水', '洪水が起きました'],
  3: ['暴動', '暴動が起きました'],
  4: ['有毒物質の流出', '有毒物質が流れ出しました'],
  5: ['飛行機の事故', '飛行機の事故が起きました', '飛行機の事故の災害が終わりました'],
  6: ['地震', '地震が起きました'],
  7: ['竜巻', '竜巻が起きました'],
  8: ['怪獣', '怪獣が現れました', '怪獣の災害が終わりました'],
  9: ['炉心溶融', '原子力発電所で炉心溶融が起きました', '炉心溶融の災害が終わりました'],
  10: ['マイクロ波の事故', 'マイクロ波発電所の事故が起きました', 'マイクロ波の事故の災害が終わりました'],
  11: ['火山の噴火', '火山が噴火しました'],
  12: ['大火', '大火が起きました'],
  13: ['大規模な暴動', '大規模な暴動が起きました'],
  14: ['大洪水', '大洪水が起きました'],
  15: ['汚染', '汚染の災害が起きました', '汚染の災害が終わりました'],
  16: ['ハリケーン', 'ハリケーンが来ました'],
  17: ['ヘリコプターの墜落', 'ヘリコプターが墜落しました', 'ヘリコプターの墜落の災害が終わりました'],
  18: ['飛行機の墜落', '飛行機が墜落しました', '飛行機の墜落の災害が終わりました'],
};
export const disasterName = (disaster: number): string => DISASTERS[disaster]?.[0] ?? '災害';
export const disasterStarted = (disaster: number): string => DISASTERS[disaster]?.[1] ?? '災害が起きました';
export const disasterEnded = (disaster: number): string => DISASTERS[disaster]?.[2] ?? `${disasterName(disaster)}が終わりました`;
/** The disasters of the menu of the original game. */
export const MENU_DISASTERS = [1, 2, 3, 6, 7, 8, 16, 18];
/** The riots: they go on for as long as no police come. */
export const RIOTS = [3, 13];

export const DISASTER_PAGE = {
  allow: '自然に起きる災害',
  allowNote: '切ると、寿命の来た発電所は、費用を払って自動で建て替わります',
  start: '災害を起こす',
  question: (disaster: number): string => `「${disasterName(disaster)}」を起こします。災害が終わるまで、日付は進みません。`,
  answer: '起こす',
  running: '災害の間は、次の災害を起こせません。',
  ended: 'この都市は終わっているので、災害を起こせません。',
  refused: (disaster: number): string => `「${disasterName(disaster)}」は始まりませんでした。起こせる場所がありません`,
};

export const ALERT = {
  note: '災害の間は日付が進みません',
  riot: '暴動は、警察を近くに出さないと長く続きます',
  left: (count: number): string => `残り ${count}`,
  guard: '州兵',
  recall: 'すべて戻す',
  recalled: '部隊をすべて戻しました',
  none: ['出せる警察の部隊がありません。警察署があると出せます', '出せる消防の部隊がありません。消防署があると出せます', '出せる軍の部隊がありません。陸軍、空軍、海軍の基地があると出せます'],
};
export const UNIT = {
  where: '出す所を押す',
  send: '出す',
  sent: (name: string): string => `${name}を出しました`,
  moves: '全部出ているので、先に出した部隊が動きます',
  short: '出ている部隊を動かす',
  /** The numbers of the reasons of a plan. */
  refused: { 2: '地図の外には出せません', 4: '水の上には出せません', 5: 'ほかの物がある所には出せません', 7: '今は出せる部隊がありません', 20: '動いている物の数が上限なので、出せません' } as Record<number, string>,
  otherwise: 'ここには出せません',
};

// ---- news ----

/** The residents that a milestone needs, by the argument of its story. */
export const MILESTONES = [2000, 10000, 30000, 60000, 90000, 120000, 500000, 1000000, 5000000, 10000000];

export const TOLD = {
  empty: 'まだありません',
  note: '新しい順に100件まで残ります。',
  built: (name: string): string => `「${name}」を建てられるようになりました`,
  usable: (name: string): string => `「${name}」を使えるようになりました`,
  milestone: (residents: string): string => `人口が${residents}人を超えました`,
  rateUp: (rate: number): string => `国の金利が${rate}%に上がりました`,
  rateDown: (rate: number): string => `国の金利が${rate}%に下がりました`,
  oldPlant: (name: string, age: number): string => `${name}が、寿命の50年に近づいています(今 ${age}年)`,
  brokenPlant: (name: string): string => `${name}が寿命で壊れました`,
  replacedPlant: (name: string): string => `${name}の寿命が来ました。資金があれば建て替わり、足りなければ壊れています`,
  prison: '刑務所の受刑者が定員を超えています',
  bridge: '橋が落ちました',
  protest: '自然保護の人たちが、木の伐採に抗議しています',
  ordinance: (name: string): string => `市議会が条例「${name}」を始めました`,
  guard: '警察、消防、軍の部隊が無いので、州兵が来ました',
  bases: { 241: '陸軍の基地ができました', 242: '空軍の基地ができました', 243: '海軍の基地ができました', 244: 'ミサイルの基地ができました', 411: '合う土地が無く、軍の基地は建ちませんでした' } as Record<number, string>,
  approval: '市長の支持率が80%以上になりました',
  /** By `status().advice`. */
  weather: { 17: '吹雪の警報が出ています', 18: 'ハリケーンの警報が出ています', 19: '竜巻の警報が出ています' } as Record<number, string>,
  dark: (tiles: string): string => `停電しています。電気の来ていない建物が${tiles}マスあります`,
  automatic: (funds: string): string => `資金が足りず、予算の自動が切れました(資金 ${funds})`,
  launch: (amount: string): string => `打ち上げ型の居住塔が飛び立ち始めました。${amount} が資金に入りました`,
  launched: '打ち上げ型の居住塔が、すべて飛び立ちました',
};

/** What the news tell about a value of the city: the graph, the story of the bad state and
 * that of the good one, and from where on the bad one is told. */
export interface Topic {
  graph: number;
  bad: number;
  good: number;
  /** For a value that is bad when it is high: tell from here on. */
  least?: number;
  texts: [(value: number) => string, (value: number) => string];
}
export const TOPICS: Record<string, Topic> = {
  // below 16 the engine can call these low
  crime: { graph: 7, bad: 16, good: 61, least: 16, texts: [(value) => `犯罪が多い状態です(指数 ${value})`, (value) => `犯罪が少なくなりました(指数 ${value})`] },
  traffic: { graph: 4, bad: 17, good: 62, least: 16, texts: [(value) => `渋滞が多い状態です(指数 ${value})`, (value) => `渋滞が少なくなりました(指数 ${value})`] },
  pollution: { graph: 5, bad: 18, good: 63, least: 16, texts: [(value) => `汚染が多い状態です(指数 ${value})`, (value) => `汚染が少なくなりました(指数 ${value})`] },
  education: { graph: 11, bad: 19, good: 64, texts: [(value) => `教育の水準が低い状態です(指数 ${value})`, (value) => `教育の水準が高くなりました(指数 ${value})`] },
  health: { graph: 10, bad: 20, good: 65, texts: [(value) => `健康の水準が低い状態です(働く人の平均寿命 ${value}年)`, (value) => `健康の水準が高くなりました(働く人の平均寿命 ${value}年)`] },
  unemployment: { graph: 12, bad: 21, good: 66, least: 10, texts: [(value) => `失業が多い状態です(失業率 ${value}%)`, (value) => `失業が少なくなりました(失業率 ${value}%)`] },
};

// ---- maps ----

/** The groups of the map window of the original, with the numbers of `DataMap`. */
export const MAP_GROUPS: [number, string][][] = [
  [[0, '建物'], [1, '区画']],
  [[2, '道路'], [3, '線路'], [4, '交通量']],
  [[5, '電気']],
  [[6, '水道']],
  [[7, '人口密度'], [8, '人口の増減']],
  [[9, '犯罪'], [10, '警察の力'], [11, '警察署']],
  [[12, '汚染']],
  [[13, '地価']],
  [[14, '消防の力'], [15, '消防署'], [16, '学校'], [17, '大学']],
];
export const MAP_PAGE = {
  kind: '地図の種類',
  picture: '都市全体の地図。押すと、上の地図がその場所へ動きます',
  land: '土地',
  water: '水',
  trees: '木',
  built: '建物・道路など',
  rubble: 'がれき',
  low: '低い土地',
  high: '高い土地',
  zones: ['低密度の住宅', '高密度の住宅', '低密度の商業', '高密度の商業', '低密度の工業', '高密度の工業', '軍の基地', '空港', '港'],
  quiet: '交通の無い道路・線路',
  power: ['届いていない', '届いている', '電線'],
  pipes: ['届いていない', '届いている', '水道管'],
  growth: ['減っている', '増えている'],
  steady: '変わらない',
  /** The two ends of the levels. */
  few: ['少ない', '多い'],
  weak: ['弱い', '強い'],
  cheap: ['安い', '高い'],
} as const;

// ---- graphs ----

export const GRAPH_PAGE = {
  kind: 'グラフの種類',
  period: '期間',
  periods: ['1年', '10年', '100年'],
  empty: 'まだ値がありません',
  most: '最大',
  least: '最小',
  month: (year: number, month: number): string => `${year}年${month}月`,
  year: (year: number): string => `${year}年`,
  monthOnly: (month: number): string => `${month}月`,
};
/** The name of each graph, the unit of its values, and what they mean, in the order of `GRAPHS`. */
export const GRAPH_TEXTS: [string, 'people' | 'thousands' | 'percent' | 'years' | 'index', string][] = [
  ['人口', 'people', '都市の人口の合計'],
  ['住宅', 'people', '住宅の区画の人口'],
  ['商業', 'people', '商業の区画の人口'],
  ['工業', 'people', '工業の区画の人口'],
  ['交通量', 'index', '道路1マスあたりの交通量の指数'],
  ['汚染', 'index', '開発した土地の広さあたりの汚染の指数'],
  ['地価', 'index', '開発した土地の広さあたりの地価の指数'],
  ['犯罪', 'index', '開発した土地の広さあたりの犯罪の指数'],
  ['電気の余り', 'percent', '使われていない電気の割合'],
  ['水の余り', 'percent', '使われていない水の割合'],
  ['寿命', 'years', '働く人の平均寿命'],
  ['教育', 'index', '働く人の教育の指数'],
  ['失業率', 'percent', '働く人のうち、仕事の無い人の割合'],
  ['国の生産', 'index', '国全体の生産の指数'],
  ['国の人口', 'thousands', '国全体の人口'],
  ['国の金利', 'percent', '公債の利率のもとになる金利'],
];
export const UNITS_OF_VALUES = {
  people: (value: string): string => `${value}人`,
  percent: (value: string): string => `${value}%`,
  years: (value: string): string => `${value}年`,
  index: (value: string): string => value,
};

// ---- population, industries, neighbors ----

export const POPULATION_PAGE = {
  total: '総人口',
  zones: '区画の人口',
  arcologies: '居住塔の人口',
  workforce: '働く人の割合',
  life: '働く人の平均寿命',
  education: '働く人の教育の指数',
  ages: '区画に住む人の年齢',
  kind: '年齢ごとの値',
  kinds: [['residents', '人数'], ['lifeExpectancy', '平均寿命'], ['education', '教育の指数']] as const,
  none: '—',
  age: (from: number): string => (from >= 95 ? `${from}歳以上` : `${from}〜${from + 4}歳`),
};
export const INDUSTRY_PAGE = {
  whole: '工業全体の税',
  note: '産業ごとの税を上げると、その産業は増えにくくなります。下げると、増えやすくなります。市の税の収入の計算には使いません。',
  empty: 'まだ工業がありません',
  demand: '国の需要',
  tax: '税',
  // the boards that explain the page and the industries
  taxes: '産業の税',
  share: '割合',
  polluting: '公害の4産業',
  largest: '一番多い割合',
  /** In the order of the engine. */
  names: ['鉄鋼・鉱業', '繊維', '石油・化学', '食品', '建設', '自動車', '航空宇宙', '金融', 'メディア', '電子機器', '観光'],
};
export const NEIGHBOR_PAGE = {
  nation: '国の人口',
  /** By the side of the map: high x, high y, low x, low y. */
  sides: ['右下', '左下', '左上', '右上'],
  ocean: '海',
  value: (value: string): string => `価値 ${value}`,
  title: '地図の端の先',
};
