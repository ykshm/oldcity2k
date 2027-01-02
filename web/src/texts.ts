// The Japanese texts of the first screen, the menu, the list of cities, a new
// city, the settings and the licenses. The texts about edits are in words.ts.
import { Difficulty } from './engine';

export const SITE = 'oldcity2k';
export const REPOSITORY = 'https://github.com/ykshm/oldcity2k';
export const UPSTREAM = 'https://github.com/Realm667/Reticulating-Splines';

export const START = {
  about: '縦持ちで遊ぶ、街づくりのゲーム(製作中)',
  aboutDesk: '街づくりのゲーム(製作中)',
  unrelated: 'Electronic Arts、Maxis とは関係がありません。原作のデータは使っていません。',
  create: '新しい都市を作る',
  sample: '見本の都市で始める',
  saved: '保存した都市を開く',
  open: 'ファイルから開く',
  licenses: 'ライセンス',
  stopped: '前回、都市を動かせなくなりました。保存した都市は残っています。',
};

export const MENU = {
  title: 'メニュー',
  rename: '名前を変える',
  cities: '都市の一覧',
  create: '新しい都市',
  exportFile: 'ファイルに書き出す',
  importFile: 'ファイルから開く',
  settings: '設定',
  licenses: 'ライセンス',
  exportNote: 'ファイル(.sc2)には、日本語の看板と名前は入りません。',
};

export const TURN = { left: '左に回す', right: '右に回す' };

export const NAME = { label: '都市の名前', save: '決める', cancel: 'やめる' };
export const SAMPLE_NAME = '見本の都市';
export const NEW_NAME = '新しい都市';
export const copyName = (name: string): string => `${name}の写し`;
/** The most characters of a name. */
export const LONGEST_NAME = 20;

export const LIST = {
  current: '遊んでいる都市',
  open: '開く',
  copy: '複製を残す',
  remove: '削除',
  empty: '保存した都市はありません。',
  note: '都市は、この端末のブラウザの中に自動で保存されます。ブラウザのデータを消すと、都市も消えます。残したい都市は、メニューの「ファイルに書き出す」で端末に保存してください。',
};
export const removal = (name: string): string => `「${name}」を消します。\n元に戻せません。`;

/** Signs, the names of facilities, and the teams of stadiums. */
export const NAMES = {
  save: '決める',
  cancel: 'やめる',
  left: (count: number): string => `あと${count}文字`,
  over: (count: number): string => `${count}文字多い`,
  sign: '看板の文字',
  write: '文字を入れる',
  rewrite: '文字を直す',
  removeSign: '看板を消す',
  placed: '看板を置きました',
  rewritten: '看板の文字を変えました',
  signRemoved: '看板を消しました',
  name: '名前',
  rename: '名前を変える',
  first: '空にして決めると、最初の名前に戻ります。',
  gone: 'この施設は、もうありません',
  stadium: '競技とチーム名',
  chooseTeam: 'チームを決める',
  sport: '競技',
  team: 'チーム名',
  teamOf: 'チーム',
  taken: 'ほかの競技場が使用中',
  later: 'あとで決める',
  teamSet: 'チームを決めました',
  teamFailed: 'この競技は選べませんでした',
};

export const SAVING = {
  failed: '保存できませんでした。このまま遊べますが、ページを閉じると続きが失われます',
  full: '端末の空きが足りず、保存できませんでした。このまま遊べますが、ページを閉じると続きが失われます',
  notSaved: '保存できていません',
  leaveTitle: '保存できていません',
  leave: '今の都市を保存できませんでした。続けると、前に保存した後の変化が失われます。',
  goOn: '続ける',
  cancel: 'やめる',
  listFailed: '保存した都市を読めませんでした',
};

export const SAID = {
  copied: (name: string): string => `「${name}」を残しました`,
  removed: (name: string): string => `「${name}」を消しました`,
  opened: (name: string): string => `「${name}」を開きました`,
  imported: (name: string): string => `「${name}」を開き、一覧に加えました`,
  plain: '災害などの途中の状態は読めなかったので、都市だけを開きました',
  broken: '保存した都市を開けませんでした',
  noSample: '見本の都市を読み込めませんでした。通信を確かめてください',
  disaster: '災害の間は書き出せません。災害が終わってから書き出してください',
  exported: 'ファイルを作りました',
  exportFailed: 'ファイルに書き出せませんでした',
};

/** Why a file did not open. */
export const FILE_ERRORS = {
  title: 'ファイルを開けません',
  kind: 'このファイルは、開ける都市のファイル(.sc2)ではありません。',
  size: 'このファイルの都市は、開ける大きさ(128×128マス)ではありません。',
  damaged: 'ファイルの中身が欠けているか、壊れています。',
  stops: 'ファイルの中身が壊れていて、都市を動かせません。',
  unread: 'ファイルを読めませんでした。',
  stays: '今の都市は変わっていません。',
  close: '閉じる',
};

export const FOUND = {
  title: '新しい都市',
  leave: 'やめる',
  again: '地形を作り直す',
  begin: 'この地形で始める',
  edit: '地形を直す',
  edited: '地形を直してあります。地形の設定を変えるか、作り直すと、直した所は消えます。',
  picture: '地形の予告の絵',
  name: '名前',
  difficulty: '難易度',
  year: '始める年',
  terrain: '地形',
  ocean: '海',
  river: '川',
  hills: '山の量',
  water: '水の量',
  trees: '木の量',
  less: 'を減らす',
  more: 'を増やす',
  failed: '地形を作れませんでした',
};
export const DIFFICULTIES: [Difficulty, string, string][] = [
  [Difficulty.easy, 'やさしい', '$20,000'],
  [Difficulty.medium, 'ふつう', '$10,000'],
  [Difficulty.hard, '難しい', '$10,000'],
];
export const DIFFICULTY_NOTES: Record<Difficulty, string> = {
  [Difficulty.easy]: '始めの資金は $20,000 です。',
  [Difficulty.medium]: '始めの資金は $10,000 です。',
  [Difficulty.hard]: '始めの資金は $10,000 です。同じ額の借金があります。',
};

export const SETTINGS = {
  title: '設定',
  screen: '画面',
  screens: [
    ['auto', '自動'],
    ['phone', 'スマホ向け'],
    ['desk', 'PC向け'],
  ] as const,
  font: '文字の形',
  fonts: [
    ['smooth', 'なめらか'],
    ['pixel', 'ドット'],
  ] as const,
  sound: '効果音',
  soundNote: '建設や災害、ボタンの音を鳴らします',
  animation: '動く絵',
  animationNote: '水面、車、建物の一部を動かします',
  meter: '計測の表示',
  meterNote: '計算と描画の時間、メモリを出します',
};

const link = (url: string, text: string): string => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
/** The paragraphs of the licenses, by heading. */
export const LICENSES: [string, string[]][] = [
  [
    'このサイトについて',
    [
      `${SITE} は、${link(UPSTREAM, 'Reticulating Splines(OpenSC2K)')} を元に作った派生です。元のプロジェクトから、一部の素材と文言を取り除いています。`,
      'Electronic Arts、Maxis とは関係がありません。原作のデータは含みません。',
      `${link(REPOSITORY, 'このサイトのソースコード')}`,
    ],
  ],
  ['プログラム', [`MIT ライセンス。${link('licenses/LICENSE.txt', '全文')}`]],
  [
    '絵と効果音',
    [
      `作者 Daniel Gimmer(Realm667)。${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}(${link('licenses/CC-BY-4.0.txt', '全文')})。${link(UPSTREAM, '配布元')}`,
      `絵は、縮小したものを作り、重ねて表示しています(${link('licenses/graphics.txt', '絵の権利表記')})。`,
      '電気が来ていない印(稲妻の形)は、色を変えたものです。点滅の前半を暗い茶から黄に、後半をほぼ黒から暗い茶に変えました。',
      `効果音は、元の音を1チャンネル(モノラル)、22,050Hz に変換したものです。一部の音は CC0 またはパブリックドメインです(${link('licenses/provenance.json', '音ごとの出どころと権利(英語)')}。元の一覧から効果音の項目だけを写しました)。`,
      '音楽(BGM)は含めていません。',
    ],
  ],
  [
    'ドットの字体',
    [
      `PixelMplus12(© 2013 itouhiro、© 2002-2013 M+ FONTS PROJECT)を加工したものです。輪郭の位置をそろえ、文字の種類を減らしました。M+ FONT LICENSE(${link('licenses/PixelMplus-LICENSE.txt', '全文')})`,
    ],
  ],
  ['そのほか', [link('licenses/THIRD_PARTY_NOTICES.txt', '第三者の権利表記(英語)')]],
];
