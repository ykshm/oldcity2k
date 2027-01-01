// The eight menus of the bar on top of the screen for a mouse. A menu has only what the
// other screen has, too.
import { ratesOf } from './budget';
import type { Desk } from './desk';
import { DESK, SPEED_NAMES } from './desk-texts';
import { Speed } from './engine';
import { INFO_PAGES } from './info';
import { DISASTER_PAGE, disasterName, MENU_DISASTERS } from './info-texts';
import { change, setting } from './settings';
import { MENU, SETTINGS } from './texts';

export interface Row {
  label: string;
  key?: string;
  run?: () => void;
  /** With a mark in front of it, or without one. */
  on?: boolean;
  /** One of several choices. */
  radio?: boolean;
  disabled?: boolean;
}
/** A line, a small text, or an entry. */
export type Entry = '-' | string | Row;

const PAGE_KEYS: Record<string, string> = { budget: 'B', ordinances: 'O', population: 'P', industries: 'I', graphs: 'G', maps: 'M', news: 'N' };
const PAGE_ORDER = ['budget', 'ordinances', 'bonds', '-', 'population', 'industries', 'graphs', 'maps', 'neighbors'];
const RECENT = 3;

export function menus(desk: Desk): [string, () => Entry[]][] {
  const { parts } = desk;
  const { clock, menu, info, windows, ui, views, builder, engine, news } = parts;
  const shown = (run: () => void) => (): void => desk.unlessAsked(run);
  const page = (id: string): Row => {
    const found = INFO_PAGES.find((known) => known.id === id)!;
    return { label: found.title, ...(PAGE_KEYS[id] && { key: PAGE_KEYS[id] }), run: shown(() => info.page(found.id)) };
  };
  const names = DESK.menus;

  return [
    [
      names.file,
      () => [
        { label: MENU.create, run: shown(() => parts.create()) },
        { label: MENU.cities, run: shown(() => void menu.list()) },
        { label: MENU.rename, run: shown(() => menu.rename()) },
        '-',
        { label: MENU.exportFile, run: () => parts.exportFile() },
        DESK.exportNote,
        { label: MENU.importFile, run: () => parts.importFile() },
        '-',
        DESK.saved,
      ],
    ],
    [
      names.speed,
      () => SPEED_NAMES.map((label, at) => ({ label, key: at ? String(at) : 'Space', radio: true, on: clock.status.speed === Speed.pause + at, run: () => ui.choose((Speed.pause + at) as Speed) })),
    ],
    [
      names.settings,
      () => [
        { label: DESK.sound, on: setting('sound'), run: () => parts.turnSound(!setting('sound')) },
        { label: DESK.animation, on: setting('animation'), run: () => parts.turnAnimation(!setting('animation')) },
        { label: DESK.dots, on: setting('font') === 'pixel', run: () => change('font', setting('font') === 'pixel' ? 'smooth' : 'pixel') },
        { label: DESK.meter, on: ui.meterShown, run: () => ui.showMeter(!ui.meterShown) },
        {
          label: DESK.automatic,
          on: clock.status.automaticBudget !== 0,
          // the page of the budget, or the question of the year, has the same switch
          disabled: windows.has('budget') || ui.asks,
          run: () => {
            engine.setBudget(ratesOf(engine.budget()), clock.status.automaticBudget === 0);
            parts.changed();
          },
        },
        '-',
        DESK.screen,
        ...SETTINGS.screens.map(([screen, label]) => ({ label, radio: true, on: setting('screen') === screen, run: () => parts.turnScreen(screen) })),
        '-',
        { label: DESK.allSettings, run: shown(() => menu.settings()) },
      ],
    ],
    [
      names.view,
      () => [
        { label: DESK.ground, key: 'V', radio: true, on: !builder.underground, run: () => builder.showUnderground(false) },
        { label: DESK.underground, key: 'U', radio: true, on: builder.underground, run: () => builder.showUnderground(true) },
        '-',
        ...views.rows.map(({ part, name, on }) => ({ label: name, on, disabled: builder.underground, run: () => views.turn(part) })),
      ],
    ],
    [
      names.disasters,
      () => {
        const { disaster, ended, question } = clock.status;
        const allowed = engine.emergency().disastersOff === 0;
        return [
          ...MENU_DISASTERS.map((kind) => ({ label: disasterName(kind), disabled: disaster + ended + question > 0, run: shown(() => desk.startDisaster(kind)) })),
          ...(ended ? [DESK.ended] : disaster ? [DESK.running] : []),
          '-',
          {
            label: DISASTER_PAGE.allow,
            on: allowed,
            run: () => {
              engine.allowDisasters(!allowed);
              parts.changed();
            },
          },
        ];
      },
    ],
    [
      names.windows,
      () => [
        ...PAGE_ORDER.map((id) => (id === '-' ? id : page(id))),
        '-',
        { label: DESK.list, run: shown(() => info.open()) },
        '-',
        ...(windows.list.length ? [DESK.openWindows, ...windows.list.map(({ key, title }, at) => ({ label: title, radio: true, on: at === 0, run: shown(() => windows.front(key)) })), '-' as const] : []),
        { label: DESK.closeWindow, key: 'Esc', disabled: !windows.list.length || ui.asks, run: () => void windows.closeFront() },
        { label: DESK.closeAll, disabled: !windows.list.length || ui.asks, run: () => windows.closeAll() },
      ],
    ],
    [
      names.news,
      () => [
        { ...page('news'), label: DESK.allNews },
        '-',
        ...(news.entries.length
          ? news.entries
              .slice(-RECENT)
              .reverse()
              .map(({ year, month, text, x, y }) => ({ label: `${year}年${month}月 ${text}`, run: shown(() => (x < 0 ? info.page('news') : parts.look(x, y))) }))
          : [DESK.noNews]),
      ],
    ],
    [
      names.help,
      () => [
        { label: DESK.keys, key: '?', run: shown(() => desk.showKeys()) },
        { label: DESK.licenses, run: shown(() => menu.licenses()) },
      ],
    ],
  ];
}
