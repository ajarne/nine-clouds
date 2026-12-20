import type { Field } from './field.ts';
import { DT } from './rules.ts';
import { Run, type Tap } from './run.ts';

/**
 * Fly a recording by simulation tick. The pilot's clock may slow down for a lesson, a crash or a
 * slow computer. The other pilot still reaches the same bend at the same moment. Multiple clouds
 * in a single tick cost multiple taps, in their original order.
 */
export class Playback {
  run: Run;
  readonly taps: readonly Tap[];
  readonly linings = new Map<number, number>();
  private next = 0;

  constructor(field: Field, taps: readonly Tap[]) {
    this.run = new Run(field);
    this.taps = taps;
  }

  at(tick: number): Run {
    const until = Math.floor(tick);
    if (this.run.tick > until) {
      this.run = new Run(this.run.field);
      this.next = 0;
      this.linings.clear();
    }
    const r = this.run;
    while (!r.ended && r.tick < until) {
      while (this.next < this.taps.length && this.taps[this.next]!.tick <= r.tick + 1) {
        const t = this.taps[this.next++]!;
        r.tap(t.x, t.y);
      }
      r.step();
      for (const e of r.events) if (e.type === 'stop' && e.count === 2) this.linings.set(e.cloud, e.tick);
    }
    return r;
  }

  /** When the player loses their last glider, compare both final scores even if the rival flew longer. */
  gap(player: Run): number {
    return player.score().total - this.at(player.ended ? Infinity : player.tick).score().total;
  }
}

/** Find the one changed cloud, matching duplicates one at a time even if a tap changed order. */
export function changedTap(before: readonly Tap[], after: readonly Tap[]): { old: Tap | null; next: Tap | null } {
  const rest = [...after];
  let old: Tap | null = null;
  for (const t of before) {
    const i = rest.findIndex((u) => t.tick === u.tick && t.x === u.x && t.y === u.y);
    if (i < 0) old = t;
    else rest.splice(i, 1);
  }
  return { old, next: rest[0] ?? null };
}

/** A short clip around the useful spot. Both versions use the exact same camera and clock. */
export function comparison(field: Field, before: readonly Tap[], after: readonly Tap[]) {
  const { old, next } = changedTap(before, after);
  const target = next ?? old;
  if (!target) throw new Error('No changed tap');
  const moved = !!(old && next && (old.x !== next.x || old.y !== next.y));
  const first = old && !moved ? Math.min(old.tick, target.tick) : target.tick;
  const last = old && !moved ? Math.max(old.tick, target.tick) : target.tick;
  const from = Math.max(field.start, first - Math.round(1.1 / DT));
  const to = Math.min(field.ticks - 1, last + Math.round(2.6 / DT));
  const action = !next ? 'Skip this cloud' : !old ? 'Add a cloud here' : moved ? 'Move a cloud here'
    : next.tick < old.tick ? 'Tap earlier' : 'Tap later';
  return {
    from, to, target, action,
    original: { tape: new Playback(field, before), mark: moved ? null : old },
    changed: { tape: new Playback(field, after), mark: next },
  };
}

export type Comparison = ReturnType<typeof comparison>;
