// The Japanese texts that explain the taxes of the industries: one fact in each line. Each line
// has its source in docs/web-port/stage7-industries.md; a line without a source must not be added.

/** The industries whose share changes the pollution, in the order of the engine. */
export const POLLUTING = [0, 1, 2, 5];

/** The value of an era moves evenly from one of these years to the next. */
const era = (...[first, second, third, fourth, last]: [number, number, number, number, number]): string =>
  first === second && second === third && third === fourth && fourth === last ? `国の需要のもとになる値は、どの年代でも${first}です` : `国の需要のもとになる値は、1900年に${first}、1950年に${second}、2000年に${third}、2050年に${fourth}、2100年からは${last}です。間の年は、前後の値の間を同じ速さで変わります`;
const POLLUTES = '公害を増やす4つの産業の1つです。条例「公害の規制」が入のとき、需要を、計算の中で10%低くします';
const CLEAN = '公害を増やす4つの産業に入っていません';
const TAUGHT = '「人口」の画面の「働く人の教育の指数」が101〜130のとき、需要を、計算の中で10%高くします。131以上では、高くしません';
const WELL_TAUGHT = '「人口」の画面の「働く人の教育の指数」が101〜130のとき、需要を、計算の中で10%高くします。131以上では20%高くし、59以下では20%低くします';
const BUILT = '区画の人口が前の月より増えた月は、需要を、計算の中で10%高くします';

/** The lines about the whole page. */
export const INDUSTRIES_HELP: string[] = [
  '変わるのは、工業の人口が11の産業に分かれる割合です。市の税の収入の計算には、使いません',
  '毎月、産業ごとに、国の需要から税の数字を引きます。0以下になった産業は、0にします。需要は、引く前に、条例や教育の指数などで変わることがあります(それぞれの産業の説明にあります)',
  '工業の人口が増えると、増えた分が、引いた後の値に比例して産業に分かれます。0の産業は増えません',
  '工業の人口が減るときは、税に関係なく、今の割合に応じて減ります',
  '国の需要は、毎月変わります。前の月の値の4分の3に、年代で決まる値の0〜2倍の間の乱数の4分の1を足した値になります',
  '「鉄鋼・鉱業」「繊維」「石油・化学」「自動車」の割合の合計が20%未満だと、公害が減ります。1回の計算で、場所ごとの値が、20〜49%のときより、およそ9分の1から11分の1小さくなります',
  'この合計が50〜79%だと、公害が増えます。1回の計算で、20〜49%のときより、およそ7分の1から9分の1大きくなります。80%以上では、およそ3分の1から4分の1です',
  '公害は毎月計算し、前の月の公害も計算に入ります。同じ割合が続くと、差は1回の計算のときより大きくなります',
  '1つの産業の割合が25%になると、工業の需要の計算で使う目標の人口が、約1%上がります。その後も、5%増えるごとに約1%上がります。目標の上限は変わりません',
];

/** The lines of each industry, by its number. */
export const INDUSTRY_HELP: string[][] = [
  // 鉄鋼・鉱業
  [POLLUTES, era(20, 30, 35, 20, 10)],
  // 繊維
  [POLLUTES, era(20, 20, 20, 50, 20)],
  // 石油・化学
  [POLLUTES, TAUGHT, era(10, 40, 30, 20, 10)],
  // 食品
  [CLEAN, era(10, 10, 10, 10, 10)],
  // 建設
  [CLEAN, BUILT, era(15, 20, 25, 20, 20)],
  // 自動車
  [POLLUTES, TAUGHT, era(5, 40, 40, 30, 20)],
  // 航空宇宙
  [CLEAN, WELL_TAUGHT, era(0, 20, 30, 40, 50)],
  // 金融
  [CLEAN, TAUGHT, era(15, 20, 25, 30, 30)],
  // メディア
  [CLEAN, TAUGHT, era(8, 16, 24, 40, 20)],
  // 電子機器
  [CLEAN, WELL_TAUGHT, era(0, 10, 80, 80, 80)],
  // 観光
  [CLEAN, era(10, 20, 30, 40, 50)],
];
