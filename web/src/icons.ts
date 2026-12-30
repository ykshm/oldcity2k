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
} as const;

export type IconName = keyof typeof PATHS;

export const icon = (name: IconName, size = 24): string =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
