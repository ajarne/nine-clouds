import { compileField, type Board } from './field.ts';
import { BoardPlanner, onPathCount } from './planner.ts';
import { DT, PTS_KEPT, PTS_LINING, PTS_LINING_3, SQUAD } from './rules.ts';
import { GROUNDED, replay } from './run.ts';

export interface Verdict {
  ok: boolean;
  onPath: number;
  best: number;
  idleLost: number;
  firstThreat: number;
  /** What a perfect pilot can earn here on top of the gliders, if three clouds are the norm. */
  value: number;
  triple: boolean;
  why: string;
}

/** What a board has to look like to be let in, by level. */
const WANT = [
  { onPath: [2, 3], best: [2, 2], lamps: [3, 3], first: 3.3, value: 800, triple: false },
  { onPath: [3, 3], best: [2, 2], lamps: [4, 5], first: 3.2, value: 1200, triple: false },
  { onPath: [4, 4], best: [2, 3], lamps: [4, 6], first: 3.1, value: 1600, triple: true },
] as const;

/** Plays a board alone and decides whether it is fair and worth playing. */
export function judgeBoard(b: Board): Verdict {
  const want = WANT[b.level]!;
  const v: Verdict = { ok: false, onPath: 0, best: 0, idleLost: 0, firstThreat: 0, value: 0, triple: false, why: '' };
  if (b.lamps.length < want.lamps[0] || b.lamps.length > want.lamps[1]) return { ...v, why: 'lamps' };
  const f = compileField([b], false);
  const idle = replay(f, []);
  let first = 1e9;
  for (let i = 0; i < SQUAD; i++) {
    if (idle.status[i] === GROUNDED) {
      v.idleLost++;
      first = Math.min(first, idle.groundedAt[i]!);
    }
  }
  v.firstThreat = (first - f.enter[0]!) * DT;
  if (v.firstThreat < want.first) return { ...v, why: 'too soon' };
  if (v.idleLost < Math.min(want.onPath[0], SQUAD)) return { ...v, why: 'harmless' };
  v.onPath = onPathCount(f, want.onPath[1] + 1).clouds;
  if (v.onPath < want.onPath[0] || v.onPath > want.onPath[1]) return { ...v, why: 'on-path' };
  const plans = new BoardPlanner(f, 0).solve(want.best[1], 20, 50);
  v.best = plans.findIndex((p) => p);
  if (v.best < want.best[0]) return { ...v, why: 'best' };
  for (const p of plans) {
    if (!p) continue;
    const worth = p.stops.reduce((n, s) => n + (s >= 3 ? PTS_LINING_3 : s === 2 ? PTS_LINING : 0), (3 - p.clouds) * PTS_KEPT);
    if (worth > v.value) {
      v.value = worth;
      v.triple = p.stops.some((s) => s >= 3);
    }
  }
  if (v.value < want.value || (want.triple && !v.triple)) return { ...v, why: 'dull' };
  return { ...v, ok: true };
}
