// The Japanese texts of the board of the view switches.
import { HIDE } from './engine';

export const VIEWS = {
  title: '表示',
  titleHiding: '表示(隠しているものがあります)',
  parts: [
    [HIDE.buildings, '建物を隠す'],
    [HIDE.zonedBuildings, '区画を見る'],
    [HIDE.networks, '道路や電線を隠す'],
    [HIDE.water, '水を隠す'],
    [HIDE.trees, '木を隠す'],
  ] as const,
  signs: '看板を出す',
  underground: '地下の表示では切り替えられません。',
};
