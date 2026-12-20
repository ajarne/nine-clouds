import type { Field } from './field.ts';
import { DT } from './rules.ts';

/**
 * How fast time runs, by tick. The rules only know ticks, so this changes nothing for bots, scores
 * or replays; it decides how a flight feels.
 *
 *  - Near lights time runs normally.
 *  - Where no light is in reach for a while the squad hurries on.
 *  - Every new sky opens in slow motion: a moment to read it.
 */
export const RUSH = 1.9;
export const LOOK = 0.5;
/** The hurry ends this long before the next light, in seconds of flight. */
export const AHEAD = 2;

const LOOK_FROM = 20;
const LOOK_TO = 190;

export function tempo(f: Field, n: number): number {
  const home = f.enter[f.boards.length]!;
  for (let k = 1; k < f.boards.length; k++) {
    const since = n - f.enter[k]!;
    if (since > LOOK_FROM && since < LOOK_TO) return LOOK;
  }
  if (n <= f.first || n > home - 20) return 1;
  const a = Math.max(0, Math.floor(n) - 10);
  const b = Math.min(f.ticks, Math.ceil(n) + Math.round(AHEAD / DT));
  return f.pairStart[a] === f.pairStart[b] ? RUSH : 1;
}

/** Seconds on the clock on the wall between two ticks of a flight. */
export function secondsBetween(f: Field, from: number, to: number): number {
  let s = 0;
  for (let n = from; n < to; n++) s += DT / tempo(f, n);
  return s;
}
