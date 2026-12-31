// The numbers that the owner reads from a real phone. All of them count from
// the last reset. Safari rounds its clock to whole milliseconds, so the averages
// are sums over many calls, not single values.

export class Series {
  count = 0;
  sum = 0;
  most = 0;

  add(value: number, count = 1): void {
    this.count += count;
    this.sum += value;
    this.most = Math.max(this.most, value);
  }

  get mean(): number {
    return this.count ? this.sum / this.count : 0;
  }

  reset(): void {
    this.count = this.sum = this.most = 0;
  }
}

/** A frame that comes later than this misses its place on a screen with 60 frames per second. */
const LATE = 25;

export class Meter {
  /** The time between frames, and the work in each. */
  readonly interval = new Series();
  readonly work = new Series();
  readonly paint = new Series();
  readonly sync = new Series();
  /** The plan of an edit, and the edit itself. */
  readonly plan = new Series();
  readonly build = new Series();
  /** One rectangle of the animations. No row shows it: it is for the checks. */
  readonly animation = new Series();
  readonly loading: [string, number][] = [];
  private readonly day = new Series();
  private mostDay = 0;
  private late = 0;

  /** Time and days of one frame. */
  calculated(time: number, days: number): void {
    this.day.add(time, days);
  }

  /** One call into the engine; a call contains one day at most. */
  step(time: number): void {
    this.mostDay = Math.max(this.mostDay, time);
  }

  frame(interval: number, work: number): void {
    this.interval.add(interval);
    this.work.add(work);
    if (interval > LATE) this.late++;
  }

  reset(): void {
    for (const series of [this.interval, this.work, this.paint, this.sync, this.plan, this.build, this.animation, this.day]) series.reset();
    this.mostDay = this.late = 0;
  }

  rows(facts: { memory: number; sheets: number; sheetPixels: number; screen: string; zoom: string }): [string, string][] {
    const ms = (value: number): string => (value < 9.95 ? value.toFixed(1) : value.toFixed(0));
    const both = (series: Series): string => `平均 ${ms(series.mean)} 最大 ${ms(series.most)}`;
    const counted = (series: Series): string => (series.count ? `${both(series)}(${series.count}回)` : 'まだありません');
    const seconds = this.interval.sum / 1000;
    const pixels = facts.sheets * facts.sheetPixels;
    const total = this.loading.reduce((sum, [, time]) => sum + time, 0);
    const day = this.day.count ? `平均 ${this.day.mean.toFixed(2)} 最大 ${ms(this.mostDay)}` : '進んでいません';

    return [
      ['計測した時間', `${seconds.toFixed(0)} 秒`],
      ['毎秒のこま数', `${this.interval.mean ? (1000 / this.interval.mean).toFixed(1) : '0'}`],
      ['遅れたこま', `${this.interval.count ? ((this.late * 100) / this.interval.count).toFixed(1) : '0'} %`],
      ['こまの間隔 ms', both(this.interval)],
      ['1こまの処理 ms', both(this.work)],
      ['1日の計算 ms', day],
      ['変化の取込 ms', both(this.sync)],
      ['予定の計算 ms', counted(this.plan)],
      ['確定 ms', counted(this.build)],
      ['描いた範囲', `${this.paint.count.toLocaleString('en-US')} 個`],
      ['範囲1個 ms', both(this.paint)],
      ['計算のメモリ', `${(facts.memory / 2 ** 20).toFixed(1)} MB`],
      ['保持した絵', `${facts.sheets} 枚 ${(pixels / 1e6).toFixed(1)} 百万画素`],
      ['画面', facts.screen],
      ['拡大率', facts.zoom],
      ['読み込み', `${(total / 1000).toFixed(2)} 秒`],
      ...this.loading.map(([name, time]): [string, string] => [`・${name}`, `${(time / 1000).toFixed(2)} 秒`]),
    ];
  }
}
