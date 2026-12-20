import { passCentre } from './bots.ts';
import type { Field } from './field.ts';
import { DT, SQUAD } from './rules.ts';
import { Run } from './run.ts';

/**
 * The one thing a newcomer is shown: where to tap for the first light.
 *
 * The mark must not lie. Whoever taps it, at any moment while it is there, must get the whole squad
 * past that light. So spot and moment are tried out in the simulation before they are shown.
 */
export interface Lesson {
  lamp: number;
  x: number;
  y: number;
  /** The mark is shown from this tick on. Tapped earlier, the cloud would be gone too soon. */
  from: number;
  /** Last tick at which it still helps. */
  until: number;
}

/** Everybody is past the first light when this much time has gone by. */
const PASS = Math.round(4 / DT);

/** Gliders the first lamp gets if a cloud is tapped at (x, y) on `tick` and nothing else happens. */
export function lostToFirst(field: Field, lamp: number, tick: number, x: number, y: number): number {
  const run = new Run(field);
  let tapped = false;
  while (!run.ended && run.tick < field.first + PASS) {
    if (!tapped && run.tick + 1 >= tick) {
      run.tap(x, y);
      tapped = true;
    }
    run.step();
  }
  let k = 0;
  for (let i = 0; i < SQUAD; i++) if (run.groundedBy[i] === lamp) k++;
  return k;
}

/** Will the clouds that are up already get everybody past the first light? */
export function settled(run: Run, lamp: number): boolean {
  const probe = run.clone();
  while (!probe.ended && probe.tick < run.field.first + PASS) probe.step();
  for (let i = 0; i < SQUAD; i++) if (probe.groundedBy[i] === lamp) return false;
  return true;
}

const STEP = 6;

/** Earliest tick from which on a tap at this spot always works, up to `until`. */
function goodFrom(field: Field, lamp: number, until: number, x: number, y: number): number {
  let from = until + STEP;
  while (from - STEP >= field.open && lostToFirst(field, lamp, from - STEP, x, y) === 0) from -= STEP;
  return from;
}

export function lessonOf(field: Field): Lesson {
  const lamp = field.pairLamp[field.pairStart[field.first]!]!;
  const c = passCentre(field, lamp, field.first + 60);
  const until = field.first;
  let best: Lesson = { lamp, x: Math.round(c.x), y: Math.round(c.y), from: until + STEP, until };
  const dx = field.lampX[lamp]! - c.x;
  const dy = field.lampY[lamp]! - c.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  /* The middle of the lit stretch first, then further and further from it: along the beam and across. */
  const tries: Array<[number, number]> = [];
  for (let a = -90; a <= 180; a += 30) for (let b = -90; b <= 90; b += 30) tries.push([a, b]);
  tries.sort((p, q) => p[0] * p[0] + p[1] * p[1] - q[0] * q[0] - q[1] * q[1]);
  for (const [along, across] of tries) {
    const x = Math.round(c.x + (dx * along - dy * across) / d);
    const y = Math.round(c.y + (dy * along + dx * across) / d);
    const from = goodFrom(field, lamp, until, x, y);
    if (from < best.from) best = { lamp, x, y, from, until };
    /* Good from the first moment on: no need to look any further out. */
    if (best.from < field.open + STEP) break;
  }
  return best;
}
