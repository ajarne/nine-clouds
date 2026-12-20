import { lifeAt, sightDist2, type Field } from './field.ts';
import {
  BOARD_H,
  CALM_TIME,
  CLOUD_BLOCK,
  CLOUD_FADE,
  CLOUD_GROW,
  DT,
  PTS_LINING,
  PTS_LINING_3,
  SPOT_TIME,
  SQUAD,
  STOP_TICKS,
  cloudRadius,
  cloudSize,
} from './rules.ts';
import { Run, replay, type Tap } from './run.ts';

/**
 * Finds strong cloud placements for a board.
 *
 * Which glider a lamp could see at which tick is fixed, so a board is a covering problem: every
 * cloud hides a set of (lamp, glider, tick) sightings, and the sightings left over must not add up
 * to a grounded glider. The search walks forward in time, always repairing the next loss, and keeps
 * a beam of the best partial plans.
 */

const SUB = 4;

export interface Plan {
  taps: Tap[];
  clouds: number;
  /** Lamps stopped per cloud, as the rules will count them. */
  stops: number[];
  lost: number;
}

interface Sighting {
  n: number;
  lamp: number;
  glider: number;
}

interface Candidate {
  x: number;
  y: number;
  born: number;
  mask: Uint32Array;
  gain: number;
}

export class BoardPlanner {
  readonly field: Field;
  readonly from: number;
  readonly to: number;
  private readonly seen: Sighting[] = [];
  private readonly words: number;
  private readonly threat: Uint32Array;
  private readonly spots: Array<{ x: number; y: number }> = [];
  /** Birth tick window in which a cloud at spot p hides sighting q: [lo, hi] (hi < lo = never). */
  private readonly lo: Int32Array;
  private readonly hi: Int32Array;

  constructor(field: Field, board: number, gridStep = 36) {
    this.field = field;
    const start = field.enter[board]!;
    this.from = Math.max(1, start - 150, field.open);
    this.to = Math.min(field.ticks - 1, field.enter[board + 1]! + 90);
    for (let n = this.from; n < this.to; n += SUB) {
      for (let p = field.pairStart[n]!; p < field.pairStart[n + 1]!; p++) {
        const lamp = field.pairLamp[p]!;
        if (field.lampBoard[lamp] !== board) continue;
        this.seen.push({ n, lamp, glider: field.pairGlider[p]! });
      }
    }
    this.words = (this.seen.length >> 5) + 1;
    this.threat = this.markThreats();

    const x0 = board * 1600;
    for (let y = 70; y <= BOARD_H - 60; y += gridStep) {
      for (let x = x0 + 40; x <= x0 + 1560; x += gridStep) this.spots.push({ x, y });
    }
    const m = this.seen.length;
    this.lo = new Int32Array(this.spots.length * m);
    this.hi = new Int32Array(this.spots.length * m);
    this.measure(cloudRadius(0));
  }

  private measure(radius: number): void {
    const f = this.field;
    const m = this.seen.length;
    const r = radius * CLOUD_BLOCK;
    for (let p = 0; p < this.spots.length; p++) {
      const { x, y } = this.spots[p]!;
      const life = lifeAt(f, x, y, 0);
      for (let q = 0; q < m; q++) {
        const s = this.seen[q]!;
        const at = s.glider * f.ticks + s.n;
        const d = Math.sqrt(
          sightDist2(f.lampX[s.lamp]!, f.lampY[s.lamp]!, f.gx[at]!, f.gy[at]!, x, y),
        );
        const need = d / r;
        const k = p * m + q;
        if (need >= 0.97) {
          this.lo[k] = 1;
          this.hi[k] = 0;
          continue;
        }
        const grow = CLOUD_GROW * (1 - Math.sqrt(1 - need));
        const gone = life - CLOUD_FADE + CLOUD_FADE * Math.sqrt(1 - need);
        this.hi[k] = s.n - Math.ceil(grow / DT) - 1;
        this.lo[k] = s.n - Math.floor(gone / DT) + 1;
      }
    }
  }

  /** Sightings that belong to a pass long enough to ground somebody. */
  private markThreats(): Uint32Array {
    const out = new Uint32Array(this.words);
    for (let i = 0; i < SQUAD; i++) {
      let light = 0;
      let last = -1;
      let group: number[] = [];
      let bad = false;
      const flush = (): void => {
        if (bad) for (const q of group) out[q >> 5]! |= 1 << (q & 31);
        group = [];
        bad = false;
      };
      this.seen.forEach((s, q) => {
        if (s.glider !== i) return;
        if (last >= 0 && s.n - last > SUB) {
          light = Math.max(0, light - ((s.n - last) * DT) / CALM_TIME);
          if (light === 0) flush();
        }
        if (s.n !== last) light += (SUB * DT) / SPOT_TIME;
        if (light >= 0.85) bad = true;
        group.push(q);
        last = s.n;
      });
      flush();
    }
    return out;
  }

  /** First loss when only the sightings outside `mask` are left, with the sightings that caused it. */
  private firstLoss(mask: Uint32Array): { tick: number; causes: number[] } | null {
    const light = FL_LIGHT;
    const last = FL_LAST;
    light.fill(0);
    last.fill(-1);
    for (let q = 0; q < this.seen.length; q++) {
      if (mask[q >> 5]! & (1 << (q & 31))) continue;
      const s = this.seen[q]!;
      const i = s.glider;
      if (last[i] === s.n) continue;
      if (last[i]! >= 0) {
        const gap = s.n - last[i]!;
        if (gap > SUB) light[i] = Math.max(0, light[i]! - ((gap - SUB) * DT) / CALM_TIME);
      }
      light[i]! += (SUB * DT) / SPOT_TIME;
      last[i] = s.n;
      if (light[i]! >= 0.93) {
        const causes: number[] = [];
        const since = s.n - Math.ceil((SPOT_TIME * 1.1) / DT);
        for (let k = q; k >= 0; k--) {
          const t = this.seen[k]!;
          if (t.n < since) break;
          if (t.glider === i && !(mask[k >> 5]! & (1 << (k & 31)))) causes.push(k);
        }
        return { tick: s.n, causes };
      }
    }
    return null;
  }

  private maskFor(spot: number, born: number): Uint32Array {
    const m = this.seen.length;
    const out = new Uint32Array(this.words);
    const base = spot * m;
    for (let q = 0; q < m; q++) {
      if (this.lo[base + q]! <= born && born <= this.hi[base + q]!) out[q >> 5]! |= 1 << (q & 31);
    }
    return out;
  }

  /** Best birth tick per spot for hiding at least one of `causes`, ranked by new threats hidden. */
  private expand(
    mask: Uint32Array,
    causes: number[],
    keep: number,
    earliest: number,
    latest = 1e9,
  ): Candidate[] {
    const m = this.seen.length;
    const out: Candidate[] = [];
    for (let p = 0; p < this.spots.length; p++) {
      const base = p * m;
      let lo = -1;
      let hi = -1;
      for (const q of causes) {
        if (this.hi[base + q]! < this.lo[base + q]!) continue;
        if (lo < 0 || this.lo[base + q]! < lo) lo = this.lo[base + q]!;
        if (this.hi[base + q]! > hi) hi = this.hi[base + q]!;
      }
      if (hi < 0) continue;
      lo = Math.max(lo, earliest);
      hi = Math.min(hi, latest);
      if (hi < lo) continue;
      /* Sweep the births with a difference array over a coarse grid. */
      const step = 12;
      const slots = Math.floor((hi - lo) / step) + 1;
      const diff = new Int32Array(slots + 1);
      for (let q = 0; q < m; q++) {
        const bit = 1 << (q & 31);
        if (!(this.threat[q >> 5]! & bit) || mask[q >> 5]! & bit) continue;
        const a = Math.max(0, Math.ceil((this.lo[base + q]! - lo) / step));
        const b = Math.min(slots - 1, Math.floor((this.hi[base + q]! - lo) / step));
        if (b < a) continue;
        diff[a]!++;
        diff[b + 1]!--;
      }
      let best = 0;
      let bestA = 0;
      let bestB = 0;
      let sum = 0;
      for (let k = 0; k < slots; k++) {
        sum += diff[k]!;
        if (sum > best) {
          best = sum;
          bestA = k;
          bestB = k;
        } else if (sum === best && bestB === k - 1) bestB = k;
      }
      if (best === 0) continue;
      const born = lo + Math.floor((bestA + bestB) / 2) * step;
      out.push({ ...this.spots[p]!, born, mask: EMPTY, gain: best });
      out[out.length - 1]!.mask = new Uint32Array([p]);
    }
    out.sort((a, b) => b.gain - a.gain);
    const picked = out.slice(0, keep);
    for (const c of picked) c.mask = this.maskFor(c.mask[0]!, c.born);
    return picked;
  }

  /**
   * Good next clouds for a player who can see up to tick `horizon`: each hides the loss at
   * `lossTick` and as much other trouble as possible. Clouds already up are taken into account.
   */
  advise(run: Run, lossTick: number, horizon: number, count: number, latest: number): Tap[] {
    const mask = new Uint32Array(this.words);
    for (let q = 0; q < this.seen.length; q++) {
      const s = this.seen[q]!;
      let gone = s.n <= run.tick || s.n > horizon || run.status[s.glider] !== 0;
      if (!gone) {
        const f = this.field;
        const at = s.glider * f.ticks + s.n;
        for (const c of run.clouds) {
          const size = cloudSize((s.n - c.born) * DT, c.life);
          if (size <= 0) continue;
          const r = c.radius * CLOUD_BLOCK * size;
          if (
            sightDist2(f.lampX[s.lamp]!, f.lampY[s.lamp]!, f.gx[at]!, f.gy[at]!, c.x, c.y) <
            r * r
          ) {
            gone = true;
            break;
          }
        }
      }
      if (gone) mask[q >> 5]! |= 1 << (q & 31);
    }
    const causes: number[] = [];
    const since = lossTick - Math.ceil((SPOT_TIME * 1.15) / DT);
    for (let q = 0; q < this.seen.length; q++) {
      const s = this.seen[q]!;
      if (s.n >= since && s.n <= lossTick && !(mask[q >> 5]! & (1 << (q & 31)))) causes.push(q);
    }
    if (!causes.length) return [];
    return this.expand(mask, causes, count, run.tick + 1, latest).map((c) => ({ tick: c.born, x: c.x, y: c.y }));
  }

  private stopsOf(mask: Uint32Array): number {
    const per = new Map<number, number>();
    for (let q = 0; q < this.seen.length; q++) {
      if (mask[q >> 5]! & (1 << (q & 31))) {
        const l = this.seen[q]!.lamp;
        per.set(l, (per.get(l) ?? 0) + SUB);
      }
    }
    let k = 0;
    for (const v of per.values()) if (v >= STOP_TICKS * 1.4) k++;
    return k;
  }

  /** Best plans by number of clouds: index = clouds used. Entries may be missing. */
  solve(maxClouds: number, width = 26, branch = 70): Array<Plan | undefined> {
    interface Node {
      mask: Uint32Array;
      taps: Tap[];
      stops: number[];
      value: number;
      loss: number;
    }
    const found: Array<Plan | undefined> = [];
    const valueOf = (stops: number[]): number =>
      stops.reduce((v, s) => v + (s >= 3 ? PTS_LINING_3 : s === 2 ? PTS_LINING : 0), 0);
    let front: Node[] = [
      { mask: new Uint32Array(this.words), taps: [], stops: [], value: 0, loss: 0 },
    ];
    for (let depth = 0; depth <= maxClouds && front.length; depth++) {
      const next: Node[] = [];
      const seenKeys = new Set<string>();
      for (const node of front) {
        const loss = this.firstLoss(node.mask);
        if (!loss) {
          const old = found[depth];
          if (!old || valueOf(old.stops) < node.value) {
            found[depth] = { taps: node.taps, clouds: depth, stops: node.stops, lost: 0 };
          }
          continue;
        }
        if (depth === maxClouds) continue;
        const earliest = this.from;
        for (const c of this.expand(node.mask, loss.causes, branch, earliest)) {
          const mask = new Uint32Array(this.words);
          for (let w = 0; w < this.words; w++) mask[w] = node.mask[w]! | c.mask[w]!;
          const after = this.firstLoss(mask);
          const stops = [...node.stops, this.stopsOf(c.mask)];
          const taps = [...node.taps, { tick: c.born, x: c.x, y: c.y }];
          const at = after ? after.tick : this.to + 1;
          const value = valueOf(stops);
          const key = `${at}|${value}|${Math.round(c.x / 60)}|${Math.round(c.y / 60)}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          next.push({ mask, taps, stops, value, loss: at });
        }
      }
      next.sort((a, b) => b.loss - a.loss || b.value - a.value);
      front = next.slice(0, width);
    }
    return found;
  }
}

const EMPTY = new Uint32Array(0);
const FL_LIGHT = new Float64Array(SQUAD);
const FL_LAST = new Int32Array(SQUAD);

/**
 * The obvious way to play: wait for the next light that would ground somebody and put a cloud on
 * the path right there. Returns how many clouds that takes if every single one is perfect.
 */
export function onPathCount(field: Field, cap = 9): { clouds: number; taps: Tap[] } {
  const taps: Tap[] = [];
  for (let guard = 0; guard < cap; guard++) {
    const run = replay(field, taps);
    let first = -1;
    let who = -1;
    for (let i = 0; i < SQUAD; i++) {
      if (run.groundedAt[i]! >= 0 && (first < 0 || run.groundedAt[i]! < first)) {
        first = run.groundedAt[i]!;
        who = i;
      }
    }
    if (first < 0) return { clouds: taps.length, taps };
    const lamp = run.groundedBy[who]!;
    /* Centre of this pass, over all gliders. */
    let sx = 0;
    let sy = 0;
    let k = 0;
    let start = first;
    for (let n = Math.max(0, first - 100); n < Math.min(field.ticks, first + 170); n++) {
      for (let p = field.pairStart[n]!; p < field.pairStart[n + 1]!; p++) {
        if (field.pairLamp[p] !== lamp) continue;
        const at = field.pairGlider[p]! * field.ticks + n;
        sx += field.gx[at]!;
        sy += field.gy[at]!;
        k++;
        if (n < start) start = n;
      }
    }
    taps.push({ tick: Math.max(1, start - 50), x: Math.round(sx / k), y: Math.round(sy / k) });
    taps.sort((a, b) => a.tick - b.tick);
  }
  return { clouds: cap + 1, taps };
}

export { Run };
