// Line icons, from the approved layout sample (docs/web-port/design/proto/js/icons.js).
const PATHS = {
  dozer: '<path d="M3 17h11M4.5 20h8a2.5 2.5 0 0 0 0-5h-8a2.5 2.5 0 0 0 0 5zM5 15V9h5l2 6M7 9V5M14 13h3M20 9v9l-3-1.500V10.500z"/>',
  zones: '<path d="M12 3l5 3.2-5 3.2-5-3.200zM6 11l5 3.2-5 3.2-5-3.200zM18 11l5 3.2-5 3.2-5-3.200z" transform="translate(0 1)"/>',
  road: '<path d="M8 3L4 21M16 3l4 18M12 4v3M12 10.500v3M12 17v3"/>',
  bolt: '<path d="M13 2L5 14h6l-1 8 9-13h-6z"/>',
  civic: '<path d="M3 9l9-6 9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18M4 18h16"/>',
  info: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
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
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 11h8M4 14c0 4 4 7 8 7s8-3 8-7"/>',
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
