// The Japanese texts that explain the ordinances: one fact in each line. Each line has its
// source in docs/web-port/stage7-ordinances.md; a line without a source must not be added.
// The page takes the amount of a year from the engine.

type People = '商業' | '住宅' | '工業';

/** `dollars` in a year for so many people. The engine counts in 75ths of a dollar. */
const amount = (who: People, people: number, kind: '収入' | '費用', dollars = 1): string =>
  `入れている間、${who}の人口(居住塔の人口の${who === '住宅' ? 6 : 12}分の1を含む)${people}人につき、年に$${dollars}の${kind}です`;
const dearer = (who: People): string => `${who}の需要が下がります。需要の計算で、${who}の税率を1%高いものとして扱います`;
const cheaper = (who: People): string => `${who}の需要が上がります。需要の計算で、${who}の税率を1%低いものとして扱います`;
const NOT_BELOW = '計算の中の税率は、0%より低くなりません';
/** The buildings of the zones count as a weak police or fire station. */
const watched = (service: '警察' | '消防'): string => `区画に建った建物の1マスにつき、そこを含む4×4マスの区切りの${service}の強さが2上がります。上がるのは最大32です`;
const station = (service: '警察' | '消防'): string =>
  `${service}署が無くても効きます。${service}署は、電気が届いていて、予算の割合が100%のとき、置いた所の強さが250です${service === '警察' ? '(刑務所の効果があると255)' : ''}`;
const LONGER = ['病院か「無料の診療所」が受け持つ、毎月生まれる人の寿命が5年延びます。元は85年です', '病院が無く、「無料の診療所」も切のときは、寿命は変わりません'];

/** The ordinances from this number on cost money, and the ones before it bring some. */
export const FIRST_COST = 4;
/** The lines of each ordinance, by its number. */
export const ORDINANCE_HELP: string[][] = [
  // 売上への税
  [amount('商業', 75, '収入'), dearer('商業')],
  // 所得への税
  [amount('住宅', 75, '収入'), dearer('住宅')],
  // 賭博の許可
  [amount('商業', 75, '収入', 2), '犯罪が増えます。犯罪の値は場所ごとに0〜255で、1回の計算で足す量は最大16です'],
  // 駐車違反の罰金
  [amount('住宅', 150, '収入')],
  // 住民の消防団
  [amount('住宅', 225, '費用'), '火災の火が、消えやすくなります', watched('消防'), station('消防')],
  // 公共の場所の禁煙
  [amount('商業', 450, '費用'), ...LONGER],
  // 無料の診療所
  [
    amount('住宅', 150, '費用'),
    '毎月生まれる人のうち、住宅の人口400人につき1人までの寿命を、35年から85年に延ばします',
    '病院が受け持つ人数に足します。病院が無くても効きます',
  ],
  // 子どもの運動の支援
  [amount('住宅', 300, '費用')],
  // 読書の推進
  [amount('住宅', 450, '費用'), '年をとっても、教育の値が下がらなくなります', '切のときは、年齢の5歳ごとの段階を1つ上がるたびに、1人の教育の値が1下がります'],
  // 薬物の防止
  [amount('住宅', 375, '費用'), ...LONGER],
  // 心肺蘇生の講習
  [amount('住宅', 450, '費用'), ...LONGER],
  // 近所の見回り
  [amount('住宅', 225, '費用'), '犯罪が減ります。犯罪の値は場所ごとに0〜255で、1回の計算で引く量は最大16です', watched('警察'), station('警察')],
  // 観光の宣伝
  [amount('商業', 75, '費用'), cheaper('商業'), NOT_BELOW],
  // 企業の誘致
  [amount('工業', 75, '費用'), cheaper('工業'), NOT_BELOW],
  // 街の美化
  [amount('住宅', 300, '費用'), cheaper('住宅'), NOT_BELOW],
  // 年1回の祭り
  [amount('商業', 225, '費用'), cheaper('商業'), NOT_BELOW],
  // 省エネの推進
  ['入れている間、総人口75人につき、年に$1の費用です', '発電所が電気を送れる建物のマスの数が、12分の1(約8%)増えます', '発電所の最大出力の数字は変わりません'],
  // 核施設の禁止
  ['費用も収入もありません', '原子力発電所を建てられなくなります', 'もう建っている原子力発電所は、そのまま動きます'],
  // 家の無い人の宿泊所
  [amount('住宅', 150, '費用'), cheaper('商業'), NOT_BELOW],
  // 公害の規制
  [
    amount('工業', 75, '費用'),
    '公害が減ります。1回の計算で、場所ごとの値がおよそ7分の1から11分の1小さくなります',
    dearer('工業'),
    '「鉄鋼・鉱業」「繊維」「石油・化学」「自動車」の需要を、計算の中で10%低くします。この4つの産業は増えにくくなります',
  ],
];
