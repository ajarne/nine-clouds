import { BOARD_W } from './rules.ts';

/** A board's flight path, resampled so that index is proportional to distance flown. */
export interface Path {
  readonly len: number;
  readonly n: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Unit tangent. The side vector of the formation is (-ty, tx). */
  readonly tx: Float64Array;
  readonly ty: Float64Array;
}

export const PATH_STEP = 4;

interface Knot {
  x: number;
  y: number;
  mx: number;
  my: number;
}

function hermite(a: Knot, b: Knot, t: number): [number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return [
    h00 * a.x + h10 * a.mx + h01 * b.x + h11 * b.mx,
    h00 * a.y + h10 * a.my + h01 * b.y + h11 * b.my,
  ];
}

/** Smooth curve through the points; it enters and leaves the board flying level to the right. */
export function buildPath(points: ReadonlyArray<readonly [number, number]>): Path {
  const knots: Knot[] = points.map(([x, y], i) => {
    const prev = points[i - 1];
    const next = points[i + 1];
    if (!prev || !next) {
      const other = (next ?? prev)!;
      return { x, y, mx: Math.abs(other[0] - x), my: 0 };
    }
    return { x, y, mx: (next[0] - prev[0]) * 0.5, my: (next[1] - prev[1]) * 0.5 };
  });

  const fine = 160;
  const fx: number[] = [];
  const fy: number[] = [];
  for (let k = 0; k + 1 < knots.length; k++) {
    for (let i = 0; i < fine; i++) {
      const [x, y] = hermite(knots[k]!, knots[k + 1]!, i / fine);
      fx.push(x);
      fy.push(y);
    }
  }
  const last = knots[knots.length - 1]!;
  fx.push(last.x);
  fy.push(last.y);

  const acc = new Float64Array(fx.length);
  for (let i = 1; i < fx.length; i++) {
    const dx = fx[i]! - fx[i - 1]!;
    const dy = fy[i]! - fy[i - 1]!;
    acc[i] = acc[i - 1]! + Math.sqrt(dx * dx + dy * dy);
  }
  const len = acc[acc.length - 1]!;
  const n = Math.floor(len / PATH_STEP) + 2;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const tx = new Float64Array(n);
  const ty = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.min(i * PATH_STEP, len);
    while (j < acc.length - 2 && acc[j + 1]! < s) j++;
    const span = acc[j + 1]! - acc[j]!;
    const f = span > 0 ? (s - acc[j]!) / span : 0;
    x[i] = fx[j]! + (fx[j + 1]! - fx[j]!) * f;
    y[i] = fy[j]! + (fy[j + 1]! - fy[j]!) * f;
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2);
    const b = Math.min(n - 1, i + 2);
    const dx = x[b]! - x[a]!;
    const dy = y[b]! - y[a]!;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    tx[i] = dx / d;
    ty[i] = dy / d;
  }
  return { len, n, x, y, tx, ty };
}

export interface PathPoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
}

/** Position `s` units along the board, plus `side` units to the right of the flight direction. */
export function pathAt(p: Path, s: number, side: number, out: PathPoint): PathPoint {
  if (s <= 0) {
    out.tx = 1;
    out.ty = 0;
    out.x = s;
    out.y = p.y[0]! + side;
    return out;
  }
  if (s >= p.len) {
    out.tx = 1;
    out.ty = 0;
    out.x = BOARD_W + (s - p.len);
    out.y = p.y[p.n - 1]! + side;
    return out;
  }
  const f = s / PATH_STEP;
  const i = Math.min(p.n - 2, Math.floor(f));
  const k = f - i;
  const tx = p.tx[i]! + (p.tx[i + 1]! - p.tx[i]!) * k;
  const ty = p.ty[i]! + (p.ty[i + 1]! - p.ty[i]!) * k;
  out.tx = tx;
  out.ty = ty;
  out.x = p.x[i]! + (p.x[i + 1]! - p.x[i]!) * k - ty * side;
  out.y = p.y[i]! + (p.y[i + 1]! - p.y[i]!) * k + tx * side;
  return out;
}
