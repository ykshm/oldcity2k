// 道具と情報の一覧。費用と大きさは native/core/sim/src/sim/tools/catalog.rs と同じ。
// kind: line=線、area=四角の範囲、point=1か所に置く、tap=押した所を調べる、none=この見本では動かない
const t = (id, name, cost, size, kind, extra = {}) => ({ id, name, cost, size, kind, ...extra });

export const GROUPS = [
  { id: 'bulldozer', name: '撤去・整地', short: '撤去', icon: 'dozer', tools: [
    t('demolish', '撤去', 1, 1, 'area', { icon: 'dozer' }),
    t('level', '平らにする', 25, 1, 'none', { icon: 'level' }),
    t('raise', '土地を上げる', 25, 1, 'none', { icon: 'raise' }),
    t('lower', '土地を下げる', 25, 1, 'none', { icon: 'lower' }),
    t('dezone', '区画の解除', 1, 1, 'area', { icon: 'dezone' }),
  ] },
  { id: 'nature', name: '自然', short: '自然', icon: 'tree', tools: [
    t('trees', '木', 3, 1, 'area', { img: 1010 }),
    t('water', '水面', 100, 1, 'area', { img: 1283 }),
  ] },
  { id: 'dispatch', name: '出動', short: '出動', icon: 'siren', tools: [
    t('d_police', '警察の出動', 0, 1, 'none', { icon: 'shield' }),
    t('d_fire', '消防の出動', 0, 1, 'none', { icon: 'flame' }),
    t('d_military', '軍の出動', 0, 1, 'none', { icon: 'siren' }),
    t('d_recall', '出動の取り消し', 0, 0, 'none', { icon: 'close' }),
  ] },
  { id: 'power', name: '電気', short: '電気', icon: 'bolt', tools: [
    t('wires', '電線', 2, 1, 'line', { img: 1014 }),
    t('coal', '石炭発電所', 4000, 4, 'point', { img: 1207 }),
    t('hydro', '水力発電所', 400, 1, 'none', { img: 1198 }),
    t('oil', '石油発電所', 6600, 4, 'point', { img: 1202 }),
    t('gas', 'ガス発電所', 2000, 4, 'point', { img: 1201 }),
    t('nuclear', '原子力発電所', 15000, 4, 'point', { img: 1203 }),
    t('wind', '風力発電所', 100, 1, 'point', { img: 1200 }),
    t('solar', '太陽光発電所', 1300, 4, 'point', { img: 1204 }),
    t('microwave', 'マイクロ波発電所', 28000, 4, 'point', { img: 1205 }),
    t('fusion', '核融合発電所', 40000, 4, 'point', { img: 1206 }),
  ] },
  { id: 'water', name: '水道', short: '水道', icon: 'drop', tools: [
    t('pipes', '水道管', 3, 1, 'line', { icon: 'pipe', under: 'pipe' }),
    t('pump', 'ポンプ', 100, 1, 'point', { img: 1220 }),
    t('tower', '給水塔', 250, 2, 'point', { img: 1235 }),
    t('treatment', '浄水場', 500, 2, 'point', { img: 1244 }),
    t('desalinization', '海水淡水化施設', 1000, 3, 'point', { img: 1250 }),
  ] },
  { id: 'rewards', name: '特別な建物', short: '特別', icon: 'star', tools: [
    t('mayors_house', '市長の家', 0, 2, 'point', { img: 1243 }),
    t('city_hall', '市役所', 0, 3, 'point', { img: 1208 }),
    t('statue', '記念像', 0, 1, 'point', { img: 1219 }),
    t('llama_dome', 'ラマ・ドーム', 0, 4, 'point', { img: 1255 }),
    t('plymouth', '居住塔 プリマス型', 100000, 4, 'point', { img: 1251 }),
    t('forest', '居住塔 森林型', 120000, 4, 'point', { img: 1252 }),
    t('darco', '居住塔 ダルコ型', 150000, 4, 'point', { img: 1253 }),
    t('launch', '居住塔 打ち上げ型', 200000, 4, 'point', { img: 1254 }),
  ] },
  { id: 'roads', name: '道路', short: '道路', icon: 'road', tools: [
    t('road', '道路', 10, 1, 'line', { img: 1029 }),
    t('highway', '高速道路', 100, 2, 'none', { icon: 'highway' }),
    t('tunnel', 'トンネル', 150, 1, 'none', { icon: 'tunnel' }),
    t('onramp', '高速の出入口', 25, 1, 'none', { icon: 'ramp' }),
    t('bus_depot', 'バス停', 250, 2, 'point', { img: 1236 }),
  ] },
  { id: 'rail', name: '鉄道', short: '鉄道', icon: 'rail', tools: [
    t('rail', '線路', 25, 1, 'line', { img: 1044 }),
    t('subway', '地下鉄', 100, 1, 'line', { icon: 'subway', under: 'subway' }),
    t('rail_depot', '駅', 500, 2, 'point', { img: 1237 }),
    t('subway_station', '地下鉄の駅', 250, 1, 'point', { img: 1233 }),
    t('subway_to_rail', '地上と地下の接続', 250, 1, 'point', { img: 1108 }),
  ] },
  { id: 'ports', name: '港', short: '港', icon: 'anchor', tools: [
    t('seaport', '港の区画', 150, 1, 'area', { img: 1299, zone: 9 }),
    t('airport', '空港の区画', 250, 1, 'area', { img: 1298, zone: 8 }),
  ] },
  { id: 'residential', name: '住宅', short: '住宅', icon: 'zoneR', tools: [
    t('r_light', '住宅 低密度', 5, 1, 'area', { img: 1291, zone: 1 }),
    t('r_dense', '住宅 高密度', 10, 1, 'area', { img: 1292, zone: 2 }),
  ] },
  { id: 'commercial', name: '商業', short: '商業', icon: 'zoneC', tools: [
    t('c_light', '商業 低密度', 5, 1, 'area', { img: 1293, zone: 3 }),
    t('c_dense', '商業 高密度', 10, 1, 'area', { img: 1294, zone: 4 }),
  ] },
  { id: 'industrial', name: '工業', short: '工業', icon: 'zoneI', tools: [
    t('i_light', '工業 低密度', 5, 1, 'area', { img: 1295, zone: 5 }),
    t('i_dense', '工業 高密度', 10, 1, 'area', { img: 1296, zone: 6 }),
  ] },
  { id: 'education', name: '教育', short: '教育', icon: 'book', tools: [
    t('school', '学校', 250, 3, 'point', { img: 1214 }),
    t('college', '大学', 1000, 4, 'point', { img: 1217 }),
    t('library', '図書館', 500, 2, 'point', { img: 1245 }),
    t('museum', '博物館', 1000, 3, 'point', { img: 1212 }),
  ] },
  { id: 'services', name: '公共', short: '公共', icon: 'shield', tools: [
    t('police_station', '警察署', 500, 3, 'point', { img: 1210 }),
    t('fire_station', '消防署', 500, 3, 'point', { img: 1211 }),
    t('hospital', '病院', 500, 3, 'point', { img: 1209 }),
    t('prison', '刑務所', 3000, 4, 'point', { img: 1216 }),
  ] },
  { id: 'parks', name: '公園・娯楽', short: '公園', icon: 'park', tools: [
    t('small_park', '小さな公園', 20, 1, 'point', { img: 1013 }),
    t('big_park', '大きな公園', 150, 3, 'point', { img: 1213 }),
    t('zoo', '動物園', 3000, 4, 'point', { img: 1218 }),
    t('stadium', '競技場', 5000, 4, 'point', { img: 1215 }),
    t('marina', 'ヨット港', 1000, 3, 'none', { img: 1248 }),
  ] },
  { id: 'signs', name: '看板', short: '看板', icon: 'sign', tools: [
    t('sign', '看板を立てる', 0, 1, 'none', { icon: 'sign' }),
  ] },
  { id: 'query', name: '問い合わせ', short: '調べる', icon: 'search', tools: [
    t('query', '問い合わせ', 0, 1, 'tap', { icon: 'search' }),
  ] },
];

export const TOOL = {};
for (const g of GROUPS) for (const tool of g.tools) { tool.group = g; TOOL[tool.id] = tool; }
export const groupOf = (id) => GROUPS.find((g) => g.id === id);

// 案1と案2で使う分類(原作の17個のまとまりを5つにまとめる)
export const CATEGORIES = [
  { id: 'land', name: '土地', icon: 'dozer', groups: ['bulldozer', 'nature', 'signs'] },
  { id: 'zone', name: '区画', icon: 'zones', groups: ['residential', 'commercial', 'industrial', 'ports'] },
  { id: 'move', name: '交通', icon: 'road', groups: ['roads', 'rail'] },
  { id: 'util', name: '電気水道', icon: 'bolt', groups: ['power', 'water'] },
  { id: 'civic', name: '施設', icon: 'civic', groups: ['services', 'education', 'parks', 'rewards'] },
];

export const INFOS = [
  { id: 'budget', name: '予算', icon: 'coin' },
  { id: 'graph', name: 'グラフ', icon: 'graph' },
  { id: 'map', name: '地図', icon: 'map' },
  { id: 'ordinance', name: '条例', icon: 'scroll' },
  { id: 'population', name: '人口', icon: 'people' },
  { id: 'industry', name: '産業', icon: 'factory' },
  { id: 'neighbors', name: '近隣の街', icon: 'globe' },
  { id: 'news', name: '新聞', icon: 'news' },
  { id: 'disaster', name: '災害', icon: 'flame' },
  { id: 'dispatch', name: '出動', icon: 'siren' },
  { id: 'view', name: '表示', icon: 'layers' },
  { id: 'file', name: '保存・設定', icon: 'gear' },
];

export const SPEEDS = [
  { name: '停止', days: 0 }, { name: 'ゆっくり', days: 1 }, { name: 'ふつう', days: 3 },
  { name: '速い', days: 8 }, { name: 'かなり速い', days: 20 }, { name: '最速', days: 60 },
];

// 仮の街を描くのに使う絵
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const HOUSES = {
  1: range(1112, 1123), 3: range(1124, 1129), 5: range(1130, 1135),
  2: [1141, 1142, 1143, 1144, 1145, 1147], 4: [1148, 1149, 1150, 1152, 1153, 1157], 6: range(1158, 1165),
};
export const BIG = { 2: [1174, 1175, 1176], 4: [1178, 1180, 1183], 6: [1188, 1189, 1190] };
export const SPRITES = [...new Set([
  1256, ...range(1270, 1283), ...range(1001, 1004), ...range(1006, 1013),
  1014, 1015, ...range(1020, 1028), 1029, 1030, ...range(1035, 1043), 1044, 1045, ...range(1050, 1058),
  ...range(1067, 1072), ...range(1291, 1296), 1298, 1299,
  ...Object.values(HOUSES).flat(), ...Object.values(BIG).flat(),
  ...Object.values(TOOL).map((x) => x.img).filter(Boolean),
])];
