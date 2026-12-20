/** Small drawings used in the interface. Original shapes, drawn by hand as paths. */

const CLOUD_D =
  'M15.5 37.5C7.9 37.5 2 32.3 2 25.6c0-5.7 4-10.2 9.6-11.5C13.4 7.2 19.6 2.5 27 2.5c5.6 0 10.6 2.7 13.6 7 1.5-.7 3.2-1.1 5-1.1 5.800 0 10.500 4.200 11.200 9.700C60.300 19.600 62 22.600 62 26.200c0 6.400-5.100 11.300-11.800 11.300Z';

export function cloudIcon(cls = ''): string {
  return `<svg class="i-cloud ${cls}" viewBox="0 0 64 40" aria-hidden="true"><path d="${CLOUD_D}"/></svg>`;
}

export function gliderIcon(cls = ''): string {
  return `<svg class="i-glider ${cls}" viewBox="0 0 48 40" aria-hidden="true"><path class="w1" d="M46 20 5 3l7.500 13.500Z"/><path class="w2" d="M46 20 5 37l7.500-13.500Z"/><path class="k" d="M46 20 12.500 16.500v7Z"/></svg>`;
}

export const ICON_BACK =
  '<svg viewBox="0 0 32 24" aria-hidden="true"><path d="M10 3h18v18H10L2 12Z" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linejoin="round"/><path d="m15 8.500 7 7m0-7-7 7" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/></svg>';

export const ICON_DICE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4.500" fill="none" stroke="currentColor" stroke-width="2.200"/><circle cx="8.300" cy="8.300" r="1.700" fill="currentColor"/><circle cx="15.700" cy="15.700" r="1.700" fill="currentColor"/><circle cx="12" cy="12" r="1.700" fill="currentColor"/></svg>';
