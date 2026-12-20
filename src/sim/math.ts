/**
 * Deterministic maths.
 *
 * ECMAScript leaves Math.sin / cos / atan2 "implementation-approximated", so a run recorded in one
 * browser could drift in another one. Everything the simulation touches is therefore built from
 * + - * / sqrt floor and 32-bit integer operations, which are exact by specification. A run is the
 * sky's seed plus at most nine taps, and it replays bit for bit in Chrome, Firefox, Safari or Node.
 */

export const TAU = 6.283185307179586;
const INV_TAU = 1 / TAU;

export function dsin(x: number): number {
  let t = x * INV_TAU;
  t -= Math.floor(t + 0.5);
  if (t > 0.25) t = 0.5 - t;
  else if (t < -0.25) t = -0.5 - t;
  const r = t * TAU;
  const q = r * r;
  return (
    r *
    (1 +
      q *
        (-1 / 6 +
          q * (1 / 120 + q * (-1 / 5040 + q * (1 / 362880 + q * (-1 / 39916800 + q / 6227020800))))))
  );
}

export function dcos(x: number): number {
  return dsin(x + TAU * 0.25);
}

function atanSmall(z: number): number {
  const q = z * z;
  return (
    z *
    (1 +
      q *
        (-1 / 3 +
          q * (1 / 5 + q * (-1 / 7 + q * (1 / 9 + q * (-1 / 11 + q * (1 / 13 - q / 15)))))))
  );
}

/** atan for |z| <= 1: two half-angle reductions bring the argument below 0.2. */
function atan01(z: number): number {
  const a = z / (1 + Math.sqrt(1 + z * z));
  const b = a / (1 + Math.sqrt(1 + a * a));
  return 4 * atanSmall(b);
}

export function datan2(y: number, x: number): number {
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  if (ax === 0 && ay === 0) return 0;
  let a = ay <= ax ? atan01(ay / ax) : TAU * 0.25 - atan01(ax / ay);
  if (x < 0) a = TAU * 0.5 - a;
  return y < 0 ? -a : a;
}

/** Small fast seeded generator (integer operations only). */
export class Rng {
  private a: number;

  constructor(seed: number) {
    this.a = seed >>> 0;
  }

  next(): number {
    this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }

  int(lo: number, hiInclusive: number): number {
    return lo + Math.floor(this.next() * (hiInclusive - lo + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  sign(): number {
    return this.next() < 0.5 ? -1 : 1;
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)]!;
  }

  /** Roughly normal (sum of uniforms, so it stays exact); sigma = 1. */
  gauss(): number {
    let s = 0;
    for (let i = 0; i < 12; i++) s += this.next();
    return s - 6;
  }
}

export function mix32(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ (b >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b);
  h ^= h >>> 15;
  return h >>> 0;
}
