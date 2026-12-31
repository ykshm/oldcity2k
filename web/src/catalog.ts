// The tools as the page shows them: their groups, Japanese names and pictures.
// The names are from docs/web-port/design/README.md. The costs, the sizes and
// what the city has come from the engine.
import type { Tool, Unit } from './engine';
import type { IconName } from './icons';

export interface Card {
  /** The number of the engine: docs/web-port/stage3.md. */
  tool: number;
  name: string;
  /** A sprite of the large size, or a line icon. */
  art: number | IconName;
}

export interface Group {
  name: string;
  /** Beside the zone rows. */
  icon?: IconName | 'zoneR' | 'zoneC' | 'zoneI';
  /** What the numbers on the cards mean. */
  note?: string;
  tools: Card[];
}

export interface Category {
  name: string;
  icon: IconName;
  groups: Group[];
}

const card = (tool: number, name: string, art: number | IconName): Card => ({ tool, name, art });

/** The sign has no number in the engine: the page treats it as a tool for one tile, too. */
export const SIGN = -10;
export const signTool: Tool = { tool: SIGN, group: -1, shape: 0, size: 1, cost: 0, available: 1, underground: 0, output: 0 };

export const CATEGORIES: Category[] = [
  {
    name: '土地',
    icon: 'dozer',
    groups: [
      {
        name: '撤去・整地',
        tools: [
          card(0, '撤去', 'dozer'),
          card(1, '平らにする', 'level'),
          card(2, '土地を上げる', 'raise'),
          card(3, '土地を下げる', 'lower'),
          card(4, '区画の解除', 'dezone'),
        ],
      },
      { name: '自然', tools: [card(12, '木', 1010), card(13, '水面', 1283)] },
    ],
  },
  {
    name: '区画',
    icon: 'zones',
    groups: [
      { name: '住宅', icon: 'zoneR', tools: [card(108, '住宅 低密度', 1291), card(109, '住宅 高密度', 1292)] },
      { name: '商業', icon: 'zoneC', tools: [card(120, '商業 低密度', 1293), card(121, '商業 高密度', 1294)] },
      { name: '工業', icon: 'zoneI', tools: [card(132, '工業 低密度', 1295), card(133, '工業 高密度', 1296)] },
      { name: '港', icon: 'anchor', tools: [card(96, '港の区画', 1299), card(97, '空港の区画', 1298)] },
    ],
  },
  {
    name: '交通',
    icon: 'road',
    groups: [
      {
        name: '道路',
        tools: [card(72, '道路', 1029), card(73, '高速道路', 'highway'), card(74, 'トンネル', 'tunnel'), card(75, '高速の出入口', 'ramp'), card(76, 'バス停', 1236)],
      },
      {
        name: '鉄道',
        tools: [card(84, '線路', 1044), card(85, '地下鉄', 'subway'), card(86, '駅', 1237), card(87, '地下鉄の駅', 1233), card(88, '地上と地下の接続', 1108)],
      },
    ],
  },
  {
    name: '電気水道',
    icon: 'bolt',
    groups: [
      {
        name: '電気',
        note: 'MWは発電所の最大の出力',
        tools: [
          card(36, '電線', 1014),
          card(38, '石炭発電所', 1207),
          card(39, '水力発電所', 1198),
          card(40, '石油発電所', 1202),
          card(41, 'ガス発電所', 1201),
          card(42, '原子力発電所', 1203),
          card(43, '風力発電所', 1200),
          card(44, '太陽光発電所', 1204),
          card(45, 'マイクロ波発電所', 1205),
          card(46, '核融合発電所', 1206),
        ],
      },
      {
        name: '水道',
        tools: [card(48, '水道管', 'pipe'), card(49, 'ポンプ', 1220), card(50, '給水塔', 1235), card(51, '浄水場', 1244), card(52, '海水淡水化施設', 1250)],
      },
    ],
  },
  {
    name: '施設',
    icon: 'civic',
    groups: [
      { name: '公共', tools: [card(156, '警察署', 1210), card(157, '消防署', 1211), card(158, '病院', 1209), card(159, '刑務所', 1216)] },
      { name: '教育', tools: [card(144, '学校', 1214), card(145, '大学', 1217), card(146, '図書館', 1245), card(147, '博物館', 1212)] },
      {
        name: '公園・娯楽',
        tools: [card(168, '小さな公園', 1013), card(169, '大きな公園', 1213), card(170, '動物園', 1218), card(171, '競技場', 1215), card(172, 'ヨット港', 1248)],
      },
      {
        name: '特別な建物',
        tools: [
          card(60, '市長の家', 1243),
          card(61, '市役所', 1208),
          card(62, '記念像', 1219),
          card(63, 'ラマ・ドーム', 1255),
          card(65, '居住塔 プリマス型', 1251),
          card(66, '居住塔 森林型', 1252),
          card(67, '居住塔 ダルコ型', 1253),
          card(68, '居住塔 打ち上げ型', 1254),
        ],
      },
      { name: '文字', tools: [card(SIGN, '看板', 'sign')] },
    ],
  },
];

/** The units against a disaster, by `Unit`. The builder puts them on the map as it does a building of one tile. */
export const UNITS: Card[] = [card(-1, '警察', 'shield'), card(-2, '消防', 'flame'), card(-3, '軍', 'star')];
export const unitTool = (unit: Unit): Tool => ({ tool: -1 - unit, group: -1, shape: 0, size: 1, cost: 0, available: 1, underground: 0, output: 0 });
export const unitOf = (tool: Tool | null): Unit | null => (tool && tool.tool < 0 && tool.tool !== SIGN ? ((-1 - tool.tool) as Unit) : null);

export const cardOf = (tool: number): Card => UNITS[-1 - tool] ?? CATEGORIES.flatMap(({ groups }) => groups.flatMap(({ tools }) => tools)).find((known) => known.tool === tool)!;

/** The tools that the page treats in a special way. */
export const Known = { demolish: 0, level: 1, raise: 2, lower: 3, dezone: 4, highway: 73, tunnel: 74, ramp: 75, railToSubway: 88 } as const;

/** The widest area of the tools that move land, in tiles: their plan takes long. */
export const LAND_SIDE = 20;
