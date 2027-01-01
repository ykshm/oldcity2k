// Line icons, from the approved layout sample (docs/web-port/design/proto/js/icons.js).
const PATHS = {
  dozer: '<path d="M3 17h11M4.5 20h8a2.5 2.5 0 0 0 0-5h-8a2.5 2.5 0 0 0 0 5zM5 15V9h5l2 6M7 9V5M14 13h3M20 9v9l-3-1.500V10.500z"/>',
  zones: '<path d="M12 3l5 3.2-5 3.2-5-3.200zM6 11l5 3.2-5 3.2-5-3.200zM18 11l5 3.2-5 3.2-5-3.200z" transform="translate(0 1)"/>',
  road: '<path d="M8 3L4 21M16 3l4 18M12 4v3M12 10.500v3M12 17v3"/>',
  bolt: '<path d="M13 2L5 14h6l-1 8 9-13h-6z"/>',
  civic: '<path d="M3 9l9-6 9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18M4 18h16"/>',
  info: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500v.1" stroke-width="2.2"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3.5"/>',
  play: '<path d="M7 4.500l12 7.5-12 7.500z" fill="currentColor"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  level: '<path d="M3 18h18M5 13h14M8 9l4 4 4-4M12 4v8"/>',
  raise: '<path d="M3 19h4l3-7h4l3 7h4M12 9V3M9 6l3-3 3 3"/>',
  lower: '<path d="M3 11h4l3 7h4l3-7h4M12 3v8M9 8l3 3 3-3"/>',
  dezone: '<path d="M12 5l9 6-9 6-9-6zM5 20L19 3"/>',
  pipe: '<path d="M3 8h9a4 4 0 0 1 4 4v9M3 14h6a1 1 0 0 1 1 1v6M3 6v10M8 21h10"/>',
  highway: '<path d="M4 3v18M20 3v18M12 3v18M8 4v3M8 11v3M8 18v2M16 4v3M16 11v3M16 18v2"/>',
  tunnel: '<path d="M3 20v-7a9 9 0 0 1 18 0v7M8 20v-6a4 4 0 0 1 8 0v6M2 20h20"/>',
  ramp: '<path d="M5 21V3M10 21V13c0-4 3-6 9-6M15 3l4 4-4 4"/>',
  subway: '<rect x="5" y="4" width="14" height="13" rx="3"/><path d="M5 11h14M9 14h.01M15 14h.01M8 17l-2 4M16 17l2 4"/>',
  menu: '<path d="M4 6.500h16M4 12h16M4 17.500h16"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  cities: '<path d="M3 21V10h6v11M9 21V4h7v17M16 21v-9h5v9M2 21h20M12 8h1M12 12h1M12 16h1"/>',
  fresh: '<path d="M12 3l9 5-9 5-9-5zM3 8v5l6 3.300M21 8v3M17 14v7M13.500 17.500h7"/>',
  save: '<path d="M12 3v11M8 10.500l4 4 4-4M4 16v4h16v-4"/>',
  load: '<path d="M12 15V4M8 7.500l4-4 4 4M4 16v4h16v-4"/>',
  settings: '<path d="M3 7h9M18 7h3M3 17h3M12 17h9"/><circle cx="15" cy="7" r="2.800"/><circle cx="9" cy="17" r="2.800"/>',
  licenses: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9.500 12h6M9.500 16h6"/>',
  edit: '<path d="M4 20l1-4.500L16.500 4 20 7.500 8.500 19zM14 6.500l3.500 3.500"/>',
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 11h8M4 14c0 4 4 7 8 7s8-3 8-7"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 8.500C14.5 7.5 13.3 7 12 7c-1.7 0-3 .9-3 2.4 0 3.4 6 1.8 6 5.2 0 1.5-1.3 2.4-3 2.4-1.4 0-2.6-.6-3-1.700M12 5v14"/>',
  scroll: '<path d="M6 3h12v18H6zM9 8l1.2 1.200L12.5 7M15 8h.5M9 14l1.2 1.2 2.3-2.200M15 14h.5"/>',
  bond: '<path d="M3 6h18v10H3zM6 20h12M6 9.500h.5M17.500 12.500h.5"/><circle cx="12" cy="11" r="2.300"/>',
  graph: '<path d="M4 4v16h16M7 15l4-5 3 3 5-7"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.3 3.3 0 0 1 0 6.200M18 14.500c2.2.7 3.5 2.5 3.5 5.5"/>',
  factory: '<path d="M3 21V11l5 3v-3l5 3V4h4l1 17zM2 21h20"/>',
  globe: '<path d="M4 21V9l5-3v15M9 21V11l6-3v13M15 21v-9l5 2v7M2 21h20"/>',
  news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12.500h7M7 16h4"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 1.5 0 3-4 2-9.500z"/>',
  shield: '<path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6zM8.5 12l2.5 2.5 4.5-5"/>',
  sign: '<path d="M3 4h18v10H3zM12 14v7M7 9h10"/>',
  turnLeft: '<path d="M5 9a8 8 0 1 1 0 7M4 3.500V9h5.500M12 9.700l4.600 2.300-4.600 2.300-4.600-2.300z"/>',
  turnRight: '<path d="M19 9a8 8 0 1 0 0 7M20 3.500V9h-5.500M12 9.700l4.600 2.300-4.600 2.300-4.600-2.300z"/>',
  eye: '<path d="M2 12c2.500-4.500 6-7 10-7s7.500 2.500 10 7c-2.500 4.500-6 7-10 7s-7.500-2.500-10-7z"/><circle cx="12" cy="12" r="3"/>',
  check: '<path d="M4 12.500l5.500 5.500L20 6.500" stroke-width="3.500"/>',
  stretch: '<path d="M2 20h6l3-9 3 9h8M19 3v11M16.500 5.500L19 3l2.500 2.500M16.500 11.500L19 14l2.500-2.500"/>',
  seaUp: '<path d="M3 19c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0M12 14V4M8.500 7.500L12 4l3.500 3.500"/>',
  seaDown: '<path d="M3 19c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0M12 4v10M8.500 10.500L12 14l3.500-3.500"/>',
  water: '<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/>',
  stream: '<path d="M9 3c-4 4 4 6 0 10-2.500 2.500-3 5-3 8M17 3c-4 4 4 6 0 10-2.500 2.500-3 5-3 8"/>',
  tree: '<path d="M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5"/>',
  forest: '<path d="M8 3l4 6h-2l3.500 6h-11L6 9H4zM8 15v5M17 7l3.500 5H19l2.500 5h-5.500M18 17v3"/>',
  star: '<path d="M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.200L12 17l-5.6 3 1.2-6.200L3 9.500l6.3-.800z"/>',
  // for the screen with a mouse
  school: '<path d="M2 9l10-5 10 5-10 5zM6 11.500V16c3 3 9 3 12 0v-4.500M22 9v6"/>',
  undo: '<path d="M8 5L3.500 9.500 8 14M4 9.500h10a5.500 5.500 0 0 1 0 11H9"/>',
  target: '<circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  ask: '<path d="M8 8.500a4 4 0 1 1 6 3.400c-1.300.8-2 1.600-2 3.100M12 19v.1" stroke-width="2.4"/>',
} as const;

export type IconName = keyof typeof PATHS;

export const icon = (name: IconName, size = 24): string =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;

const ZONES = { zoneR: ['住', 'r'], zoneC: ['商', 'c'], zoneI: ['工', 'i'] } as const;

/** A line icon, or the colored mark of a zone. */
export function mark(name: IconName | keyof typeof ZONES, size: number): string {
  if (!(name in ZONES)) return icon(name as IconName, size);
  const [letter, color] = ZONES[name as keyof typeof ZONES];
  return `<span class="zone-mark ${color}" aria-hidden="true">${letter}</span>`;
}
