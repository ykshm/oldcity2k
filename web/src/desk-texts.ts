// The Japanese texts of the screen for a mouse. The names of the tools, the pages and the
// switches are those of the other screen.
import { Shape, type Tool } from './engine';
import { Known, SIGN } from './catalog';

/** In the head of a page that stops the time. */
export const STOPS = '開いている間、時間は止まります';
export const TUNNEL = {
  title: 'トンネルを掘る',
  question: (tiles: number): string => `山の反対側の出口まで、${tiles}マスを掘ります。`,
  cost: '費用',
  rest: '残りの資金',
  leave: 'やめる',
  dig: '掘る',
};

export const SPEED_NAMES = ['停止', 'ゆっくり', 'ふつう', '速い', '最速'];

export const DESK = {
  menus: { file: 'ファイル', speed: '速さ', settings: '設定', view: '表示', disasters: '災害', windows: '窓', news: '知らせ', help: 'ヘルプ' },
  menu: 'メニュー',
  saved: '都市は自動で保存されます',
  exportNote: '日本語の看板と名前は、ファイルに入りません',
  sound: '効果音',
  animation: '動く絵',
  dots: 'ドットの字体',
  meter: '計測の表示',
  automatic: '予算を自動で決める',
  screen: '画面',
  allSettings: '設定の窓',
  ground: '地上',
  underground: '地下',
  running: '災害の間は、次の災害を起こせません',
  ended: 'この都市は終わっています',
  list: '情報の一覧',
  openWindows: '開いている窓(押すと前に出ます)',
  closeWindow: 'いちばん前の窓を閉じる',
  closeAll: '全部閉じる',
  allNews: '知らせの一覧',
  noNews: '知らせはまだありません',
  keys: 'キーとマウス',
  licenses: 'ライセンス',

  tools: '道具',
  status: '状態',
  map: '地図',
  hold: '長く押すか、右下の三角を押すと一覧',
  sign: '看板',
  ask: '調べる',
  asking: '問い合わせ',
  askHint: '調べる所を押す',
  center: '中央へ移動',
  centerHint: '中央にする所を押す',
  mapWindow: '地図の窓',
  turnLeft: '左に回す',
  turnRight: '右に回す',
  larger: '拡大',
  smaller: '縮小',
  largest: 'これより大きくできません',
  smallest: 'これより小さくできません',
  groundView: '地上の表示',
  undergroundView: '地下の表示',
  onlyDisaster: '災害の間だけ使えます',
  unitsLeft: (count: number): string => `残り ${count}`,

  idle: '道具を選んでいません。地図を引くと動き、押すと、そこの情報が出ます',
  undo: '1つ戻す',
  undoNote: '直前の1回を戻す。日が進むと戻せません',
  undone: '1つ戻しました',
  nothing: '戻せるものがありません',
  weather: '今の天気',
  demand: '需要: 緑は住宅、青は商業、黄は工業。線より上は足りない、下は余っている',
  demandName: '住宅、商業、工業の需要',
  state: '災害と、市民が求めているもの',
  calm: '災害なし',
  wanted: (what: string): string => `求めているもの: ${what}`,
  direction: '地図の向き',
  /** By `status().rotation`. */
  directions: ['回転なし', '左に90度', '180度', '右に90度'],
  zoom: '拡大率',
  funds: '資金。押すと予算',
  city: '都市の名前',

  here: 'ここを中央にする',
  remove: '撤去',
  noTool: '同じ道具はありません',
  stopAnswer: '先に、窓の質問に答えてください',
};

/** The fifteen categories in the order of the desktop version, each with a longer name. */
export const GROUP_NAMES: Record<string, string> = { 撤去: '撤去・整地', 出動: '緊急出動', 特別: '特別な建物', 公園: '公園・娯楽' };

/** What to do with a tool before the first press. */
const FIRST: Record<number, string> = {
  39: '滝を押すと建ちます',
  [Known.tunnel]: '山の斜面を押す',
  [Known.ramp]: '高速道路と道路の角を押すと建ちます',
  [Known.railToSubway]: '線路か地下鉄の隣を押すと建ちます',
  172: '水辺を押すと建ちます',
  [Known.level]: '高さの手本にする所から引いて、離すと変わります',
  [Known.demolish]: '引いて、離すと壊れます',
  [Known.raise]: '引いて、離すと変わります',
  [Known.lower]: '引いて、離すと変わります',
  [Known.dezone]: '引いて、離すと解除します',
  12: '引いて、離すと植わります',
  13: '引いて、離すと水になります',
  [SIGN]: '押した所に文字を入れます',
};
export const pullHint = (tool: Tool): string => FIRST[tool.tool] ?? (tool.shape === Shape.point ? '押した所に建ちます' : tool.shape === Shape.area ? '引いて、離すと決まります' : '引いて、離すと建ちます');

/** The list of the keys. The code that reads them is in desk.ts. */
export const KEY_ROWS: [string, ...string[]][] = [
  ['地図を動かす', 'W A S D', '矢印'],
  ['速く動かす', 'Shift + 上のキー'],
  ['拡大 / 縮小', 'E / Q', '+ / -'],
  ['100%に戻す', '0'],
  ['左 / 右に回す', ', / .'],
  ['地下と地上を切り替える', 'U'],
  ['地上にする', 'V'],
  ['停止と再開', 'Space'],
  ['速さ', '1〜4'],
  ['撤去 / 問い合わせ / 中央へ移動', 'X / Z / C'],
  ['同じ分類の次 / 前の道具', '] / ['],
  ['引くのを取り消す、道具をやめる、窓を閉じる', 'Esc'],
  ['1つ戻す', 'Ctrl + Z'],
  ['予算 / 条例', 'B / O'],
  ['グラフ / 地図 / 知らせ', 'G / M / N'],
  ['人口 / 産業', 'P / I'],
  ['この一覧', '?'],
];
export const MOUSE_ROWS: [string, ...string[]][] = [
  ['建てる', '左で引いて離す'],
  ['建物を建てる', '左クリック'],
  ['地図を動かす', '右か中で引く', 'Space + 左で引く'],
  ['地図を動かす(道具なし)', '左で引く'],
  ['問い合わせ(道具なし)', '左クリック'],
  ['問い合わせ(道具を選んだまま)', 'Shift + 左クリック'],
  ['引くのを取り消す、道具をやめる', '右クリック'],
  ['その場所のメニュー(道具なし)', '右クリック'],
  ['そこの物と同じ道具を選ぶ', '中クリック'],
  ['拡大 / 縮小', 'ホイール'],
  ['分類の道具の一覧', '長押し', '右クリック'],
  ['窓を動かす', '見出しを引く'],
  ['グラフ、地図の窓の大きさを変える', '右下の角を引く'],
];
