// The Japanese texts of the terrain editor of a new city.
import { LandTool, Mark, PlanState, WHOLE_MAP, type LandPlan, type LandToolFacts } from './engine';
import type { IconName } from './icons';
import { reasonText } from './words';

/** The densities of a forest that the player can choose, in percent. */
export const DENSITIES = [50, 75, 100, 125, 150];

export const LAND = {
  title: '地形を編集中',
  sea: (level: number): string => `海面の高さ ${level}`,
  begin: 'この地形で始める',
  leave: 'やめる',
  undo: '1つ戻す',
  undone: '1つ戻しました',
  unsaved: '編集中の地形は保存されません。ページを閉じると消えます',
  tools: '地形の道具',
  confirm: '確定',
  cancel: '取消',
  /** The button of the sea tools without a plan. */
  again: '予定を見る',
  /** The question of the button that leaves. */
  leaveTitle: '編集をやめる',
  leaveQuestion: '新しい都市の画面に戻ります。',
  keep: '編集を残して戻る',
  drop: '編集を捨てて戻る',
  dropNote: '捨てると、今回の編集を始める前の地形に戻ります。',
  stay: '編集を続ける',
  /** The options of a tool. */
  brush: '筆',
  width: '幅',
  fill: '塗り方',
  fills: [
    ['round', '丸い筆', '線に沿う'],
    ['square', '四角い筆', '線に沿う'],
    ['area', '範囲', '四角の中'],
  ] as const,
  density: '密度',
  levels: '段数',
  directions: [
    [1, '上げる'],
    [-1, '下げる'],
  ] as const,
};

/** The names and pictures, by the number of the tool. The order is that of the engine. */
export const LAND_TOOLS: Record<number, [string, IconName]> = {
  [LandTool.raise]: ['上げる', 'raise'],
  [LandTool.lower]: ['下げる', 'lower'],
  [LandTool.stretch]: ['引き伸ばす', 'stretch'],
  [LandTool.level]: ['平らにする', 'level'],
  [LandTool.raiseSea]: ['海面を上げる', 'seaUp'],
  [LandTool.lowerSea]: ['海面を下げる', 'seaDown'],
  [LandTool.water]: ['水', 'water'],
  [LandTool.stream]: ['川', 'stream'],
  [LandTool.trees]: ['木', 'tree'],
  [LandTool.forest]: ['森', 'forest'],
};

export type Fill = (typeof LAND.fills)[number][0];
/** What the player chose for a tool. */
export interface LandChoice {
  fill: Fill;
  width: number;
  /** Up, or down when negative. */
  levels: number;
  density: number;
}

/** The button that opens the options: a label and the chosen values. */
export function choiceText(tool: LandToolFacts, { fill, width, levels, density }: LandChoice): [string, string] {
  if (tool.mostLevels) return [LAND.levels, `${levels > 0 ? '上へ' : '下へ'}${Math.abs(levels)}`];
  const brush = fill === 'area' ? '範囲' : `${fill === 'round' ? '丸' : '四角'} ${LAND.width}${width}`;
  return [LAND.brush, tool.hasDensity ? `${brush} ${density}%` : brush];
}

/** What to do before the first tile. */
export function landHint(tool: LandToolFacts, { fill }: LandChoice): string {
  if (tool.tool === LandTool.stretch) return '動かす所を押す';
  if (tool.tool === LandTool.stream) return '川の始まりを押す';
  if (tool.shape === WHOLE_MAP) return '1回に1段動かします';
  if (tool.tool === LandTool.level) return '高さの手本にする所を押す';
  return tool.widestBrush && fill !== 'area' ? '始点を押す' : '始めの角を押す';
}

/** The same with a mouse: a pull plans, and its end builds. */
export function landPullHint(tool: LandToolFacts): string {
  if (tool.tool === LandTool.stretch) return '押した所が動きます';
  if (tool.tool === LandTool.stream) return '押した所から川が流れます';
  if (tool.shape === WHOLE_MAP) return '1回に1段動かします';
  if (tool.tool === LandTool.level) return '高さの手本にする所から引いて、離すと変わります';
  return '引いて、離すと変わります';
}

export interface LandText {
  title: string;
  note: string;
  rest: string;
  bad: boolean;
}

/** The strip while a plan shows. */
export function landText(plan: LandPlan, tool: LandToolFacts, choice: LandChoice, single: boolean, seaLevel: number): LandText {
  const [name] = LAND_TOOLS[tool.tool]!;
  const ready = plan.state === PlanState.ready;
  if (!ready) return { title: name, note: reasonText(plan.reason, tool.tool), rest: '', bad: true };
  if (tool.shape === WHOLE_MAP) return { title: name, note: `海面の高さ ${seaLevel + 1} → ${plan.seaLevel + 1}`, rest: `${plan.placed.toLocaleString('en-US')}マスが変わります`, bad: false };

  const text = { title: `${name} ${plan.placed}マス`, note: '', rest: '', bad: false };
  if (tool.mostLevels) {
    const moved = Math.abs(plan.levels);
    return { ...text, title: `${name} ${plan.levels > 0 ? '上へ' : '下へ'}${moved}段`, note: moved < Math.abs(choice.levels) ? `限界の${moved}段まで動きます` : '', rest: plan.affected ? '橙も変わります' : '' };
  }
  if (plan.tiles.some(({ mark, reason }) => mark === Mark.refused && reason !== 10)) text.note = '赤は対象外';
  else if (plan.affected) text.note = '橙も変わります';
  if (single && tool.shape !== 0) text.rest = `「終」を引くと${choice.fill === 'area' || !tool.widestBrush ? '広がります' : '伸びます'}`;
  return text;
}
