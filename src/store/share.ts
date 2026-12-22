import { CLOUDS } from '../sim/rules.ts';
import type { Tap } from '../sim/run.ts';
import { SKIES } from '../sim/skies.ts';
import { tidy } from './names.ts';

/**
 * A whole flight in less than a hundred characters: which sky, the callsign, and at most nine taps.
 * That fits into a small QR code, so a pilot can take the flight home on their own phone while the
 * booth itself stays without a network.
 *
 * The score is not in there. Whoever opens the code flies the taps again and reads the score off
 * that flight, so a code cannot claim more than it has flown.
 */
export interface Shared {
  /** Row in the table of skies. */
  sky: number;
  name: string;
  taps: Tap[];
}

const VERSION = 1;
/** Taps may lie a little outside the board on screens of another shape. */
const SHIFT = 1024;
const TICK_BITS = 13;
const X_BITS = 13;
const Y_BITS = 12;

const clamp = (v: number, bits: number): number => Math.max(0, Math.min(2 ** bits - 1, Math.round(v)));

function check(bytes: ArrayLike<number>, n: number): number {
  let h = 7;
  for (let i = 0; i < n; i++) h = (h * 31 + bytes[i]! + 1) & 255;
  return h;
}

export function encode(f: Shared): string {
  const bytes: number[] = [];
  let free = 0;
  const put = (value: number, bits: number): void => {
    for (let i = bits - 1; i >= 0; i--) {
      if (!free) {
        bytes.push(0);
        free = 8;
      }
      free--;
      if ((value >> i) & 1) bytes[bytes.length - 1]! |= 1 << free;
    }
  };
  const name = new TextEncoder().encode(tidy(f.name)).slice(0, 63);
  put(VERSION, 3);
  put(f.sky, 9);
  put(f.taps.length, 4);
  for (const t of f.taps) {
    put(clamp(t.tick, TICK_BITS), TICK_BITS);
    put(clamp(t.x + SHIFT, X_BITS), X_BITS);
    put(clamp(t.y + SHIFT, Y_BITS), Y_BITS);
  }
  put(name.length, 6);
  for (const b of name) put(b, 8);
  bytes.push(check(bytes, bytes.length));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns null for anything that is not a complete, undamaged flight. */
export function decode(code: string): Shared | null {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const end = bytes.length - 1;
  if (end < 3 || check(bytes, end) !== bytes[end]) return null;
  let at = 0;
  const get = (bits: number): number => {
    let v = 0;
    for (let i = 0; i < bits; i++, at++) v = v * 2 + ((bytes[at >> 3]! >> (7 - (at & 7))) & 1);
    return at <= end * 8 ? v : NaN;
  };
  if (get(3) !== VERSION) return null;
  const sky = get(9);
  const count = get(4);
  if (!(sky < SKIES.length) || !(count <= CLOUDS)) return null;
  const taps: Tap[] = [];
  for (let i = 0; i < count; i++) {
    const tap = { tick: get(TICK_BITS), x: get(X_BITS) - SHIFT, y: get(Y_BITS) - SHIFT };
    if (Number.isNaN(tap.y) || (i > 0 && tap.tick < taps[i - 1]!.tick)) return null;
    taps.push(tap);
  }
  const length = get(6);
  const name = Array.from({ length }, () => get(8));
  if (Number.isNaN(length) || name.some(Number.isNaN)) return null;
  return { sky, name: tidy(new TextDecoder().decode(Uint8Array.from(name))), taps };
}

/** The game on the web. A copy that was started from a file sends phones here. */
const PUBLIC = 'https://ajarne.github.io/nine-clouds/';

/**
 * Where a code leads: the address that the crew has set (`?home=https://...`), the one this copy is
 * served from, or the public one.
 */
export function homeAddress(set: string): string {
  for (const a of [set, location.protocol === 'https:' ? location.origin + location.pathname : '', PUBLIC]) {
    try {
      const u = new URL(a);
      if (u.protocol === 'https:' || u.protocol === 'http:') return `${u.origin}${u.pathname}`;
    } catch {
      /* Not an address. */
    }
  }
  return '';
}

/** `booth`: there is a camera where this code hangs, so whoever flies it can hand the flight in there. */
export const linkTo = (address: string, f: Shared, booth = false): string => `${address}#${booth ? 'b' : 'f'}=${encode(f)}`;

export const isLink = (hash: string): boolean => /^#[bf]=/.test(hash);
export const fromBooth = (hash: string): boolean => hash.startsWith('#b=');

export function readLink(hash: string): Shared | null {
  return isLink(hash) ? decode(hash.slice(3)) : null;
}

/**
 * The other way round, from a phone to the booth. Without the address the code has a third fewer dots,
 * which is what counts for a webcam an arm's length away.
 */
const PASS = '9:';
export const passFor = (f: Shared): string => PASS + encode(f);

/** Whatever somebody holds up to the camera: a pass from a phone, or a link with a flight in it. */
export function readPass(text: string): Shared | null {
  if (text.startsWith(PASS)) return decode(text.slice(PASS.length));
  const at = text.indexOf('#');
  return at < 0 ? null : readLink(text.slice(at));
}
