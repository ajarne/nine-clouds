import { BLOCKS, codewords, EC, formatBits, formatSpots, frameOf, MASKS, path, type Frame } from './qr.ts';

/**
 * Finds and reads a QR code in a camera picture. The other half of `qr.ts`, and only for codes like
 * ours: bytes, error correction level M, versions 1 to 15.
 *
 * A phone in somebody's hand is tilted, a little out of focus and has a lamp mirrored in it. So the
 * three corners only say roughly where the code is. After that the known parts of the code, its frame,
 * are laid over the picture and moved until light falls on light and dark on dark.
 */
export interface Point {
  x: number;
  y: number;
}

export interface Sighting {
  /** What the code says, or null if it was seen but could not be read. */
  text: string | null;
  /** Its corners in the picture, clockwise from the upper left one of the code. */
  corners: Point[];
  /** Pixels per module. Below about 2.5 the phone is too far away. */
  scale: number;
}

interface Corner extends Point {
  size: number;
  seen: number;
}

/** From the plane of the code, in modules, to pixels. */
type Warp = [number, number, number, number, number, number, number, number];

/** Reuses its memory, because a camera delivers pictures of one size several times a second. */
export class QrReader {
  private w = 0;
  private h = 0;
  private gray = new Uint8Array(0);
  private sum = new Uint32Array(0);
  private dark = new Uint8Array(0);

  /** `rgba` as it comes out of a canvas. */
  read(rgba: ArrayLike<number>, w: number, h: number): Sighting | null {
    this.take(rgba, w, h);
    let best: Sighting | null = null;
    for (const [a, b, c] of this.triples()) {
      const s = this.decode(a, b, c);
      if (s?.text) return s;
      best ??= s;
    }
    return best;
  }

  /** Grey values, their sums from the upper left corner, and what is darker than its surroundings. */
  private take(rgba: ArrayLike<number>, w: number, h: number): void {
    if (this.w !== w || this.h !== h) {
      this.w = w;
      this.h = h;
      this.gray = new Uint8Array(w * h);
      this.dark = new Uint8Array(w * h);
      this.sum = new Uint32Array((w + 1) * (h + 1));
    }
    const { gray, sum, dark } = this;
    const row = w + 1;
    for (let y = 0, i = 0; y < h; y++) {
      let line = 0;
      for (let x = 0; x < w; x++, i++) {
        const v = (rgba[i * 4]! * 77 + rgba[i * 4 + 1]! * 150 + rgba[i * 4 + 2]! * 29) >> 8;
        gray[i] = v;
        line += v;
        sum[(y + 1) * row + x + 1] = sum[y * row + x + 1]! + line;
      }
    }
    const r = Math.max(12, Math.round(Math.min(w, h) / 15));
    for (let y = 0, i = 0; y < h; y++) {
      const y0 = Math.max(0, y - r) * row;
      const y1 = Math.min(h, y + r + 1) * row;
      const rows = (y1 - y0) / row;
      for (let x = 0; x < w; x++, i++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(w, x + r + 1);
        const total = sum[y1 + x1]! - sum[y1 + x0]! - sum[y0 + x1]! + sum[y0 + x0]!;
        dark[i] = (gray[i]! * 1.03 + 3) * rows * (x1 - x0) < total ? 1 : 0;
      }
    }
  }

  /* Corners: dark, light, dark, light, dark in the proportion 1 : 1 : 3 : 1 : 1, in every direction. */

  private corners(): Corner[] {
    const { w, h, dark } = this;
    const found: Corner[] = [];
    const step = h > 500 ? 3 : 2;
    const at: number[] = [];
    for (let y = 1; y < h; y += step) {
      at.length = 0;
      at.push(0);
      for (let x = 1, i = y * w + 1; x < w; x++, i++) if (dark[i] !== dark[i - 1]) at.push(x);
      at.push(w);
      const first = dark[y * w] ? 0 : 1;
      for (let k = first; k + 5 < at.length; k += 2) {
        if (!fits(at[k + 1]! - at[k]!, at[k + 2]! - at[k + 1]!, at[k + 3]! - at[k + 2]!, at[k + 4]! - at[k + 3]!, at[k + 5]! - at[k + 4]!)) continue;
        const wide = at[k + 5]! - at[k]!;
        const down = this.across((at[k + 2]! + at[k + 3]!) / 2, y, 0, 1, wide);
        if (!down) continue;
        const along = this.across(down.x, down.y, 1, 0, wide);
        if (!along) continue;
        const size = (down.size + along.size) / 2;
        const same = found.find((c) => Math.abs(c.x - along.x) < size * 2 && Math.abs(c.y - along.y) < size * 2 && Math.abs(c.size - size) < c.size * 0.4);
        if (same) {
          const n = ++same.seen;
          same.x += (along.x - same.x) / n;
          same.y += (along.y - same.y) / n;
          same.size += (size - same.size) / n;
        } else found.push({ x: along.x, y: along.y, size, seen: 1 });
      }
    }
    return found.sort((a, b) => b.seen - a.seen).slice(0, 14);
  }

  /** The same five stripes through a point in another direction. Returns their middle and the size of a module. */
  private across(x: number, y: number, dx: number, dy: number, wide: number): { x: number; y: number; size: number } | null {
    const { w, h, dark } = this;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const is = (t: number): number => {
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      return px < 0 || py < 0 || px >= w || py >= h ? -1 : dark[py * w + px]!;
    };
    if (is(0) !== 1) return null;
    const limit = wide * 1.5;
    const run = [0, 0, 0, 0, 0];
    let t = 0;
    for (let part = 2, want = 1; part >= 0; part--, want ^= 1) for (; is(t) === want && run[part]! < limit; t--) run[part]!++;
    const start = t + 1;
    t = 1;
    for (let part = 2, want = 1; part <= 4; part++, want ^= 1) for (; is(t) === want && run[part]! < limit; t++) run[part]!++;
    const [a, b, c, d, e] = run as [number, number, number, number, number];
    const total = a + b + c + d + e;
    if (!fits(a, b, c, d, e) || total > wide * 1.8 || total < wide * 0.55) return null;
    const mid = start + a + b + c / 2;
    return { x: dx ? x0 + mid : x, y: dy ? y0 + mid : y, size: total / 7 };
  }

  /** Three corners that could belong together, the likeliest first. In the order upper left, upper right, lower left. */
  private triples(): Array<[Corner, Corner, Corner]> {
    const all = this.corners().filter((c) => c.seen > 1);
    const out: Array<{ cost: number; three: [Corner, Corner, Corner] }> = [];
    const gap = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        for (let k = j + 1; k < all.length; k++) {
          const p = [all[i]!, all[j]!, all[k]!];
          const small = Math.min(p[0]!.size, p[1]!.size, p[2]!.size);
          const large = Math.max(p[0]!.size, p[1]!.size, p[2]!.size);
          if (large > small * 1.8) continue;
          /* The upper left corner is the one between the two that are farthest apart. */
          const far = [gap(p[1]!, p[2]!), gap(p[0]!, p[2]!), gap(p[0]!, p[1]!)];
          const o = far.indexOf(Math.max(...far));
          const [tl, a, b] = [p[o]!, p[(o + 1) % 3]!, p[(o + 2) % 3]!];
          const [la, lb] = [gap(tl, a), gap(tl, b)];
          const lean = Math.abs((la * la + lb * lb - far[o]! ** 2) / (2 * la * lb));
          const uneven = Math.abs(Math.log(la / lb));
          const modules = (la + lb) / 2 / ((small + large) / 2);
          if (lean > 0.5 || uneven > 0.6 || modules < 11 || modules > 95) continue;
          const turned = (a.x - tl.x) * (b.y - tl.y) - (a.y - tl.y) * (b.x - tl.x) > 0;
          out.push({ cost: lean + uneven + Math.log(large / small) - Math.min(tl.seen + a.seen + b.seen, 30) * 0.01, three: turned ? [tl, a, b] : [tl, b, a] });
        }
      }
    }
    return out.sort((a, b) => a.cost - b.cost).slice(0, 5).map((t) => t.three);
  }

  /* From three corners to words */

  private decode(tl: Corner, tr: Corner, bl: Corner): Sighting | null {
    const guess = (Math.hypot(tr.x - tl.x, tr.y - tl.y) / ((tl.size + tr.size) / 2) + Math.hypot(bl.x - tl.x, bl.y - tl.y) / ((tl.size + bl.size) / 2)) / 2 + 7;
    const near = Math.round((guess - 17) / 4);
    const tries: Array<{ score: number; frame: Frame; warp: Warp }> = [];
    for (let v = Math.max(1, near - 3); v <= Math.min(15, near + 3); v++) {
      const frame = frameOf(v);
      for (const fourth of this.fourth(tl, tr, bl, frame.n)) {
        const warp = through([tl, tr, bl, fourth], frame.n);
        tries.push({ score: this.match(frame, warp), frame, warp });
      }
    }
    tries.sort((a, b) => b.score - a.score);
    let seen: Sighting | null = null;
    for (const t of tries.slice(0, 3)) {
      const { frame } = t;
      const warp = this.settle(frame, t.warp);
      const n = frame.n;
      const at = (x: number, y: number): Point => ({ x: px(warp, x, y), y: py(warp, x, y) });
      const corners = [at(0, 0), at(n, 0), at(n, n), at(0, n)];
      const scale = Math.sqrt(area(corners)) / n;
      seen ??= { text: null, corners, scale };
      const text = this.words(frame, warp);
      if (text !== null) return { text, corners, scale };
    }
    return seen;
  }

  /**
   * Where the middle of the fourth corner would be, if the code had one there. A flat view puts it across from
   * the first corner. A tilted one does not, and the small square near it shows how much.
   */
  private fourth(tl: Point, tr: Point, bl: Point, n: number): Point[] {
    const u = { x: (tr.x - tl.x) / (n - 7), y: (tr.y - tl.y) / (n - 7) };
    const v = { x: (bl.x - tl.x) / (n - 7), y: (bl.y - tl.y) / (n - 7) };
    const flat = { x: tr.x + bl.x - tl.x, y: tr.y + bl.y - tl.y };
    if (n < 25) return [flat];
    const from = { x: flat.x - 3 * (u.x + v.x), y: flat.y - 3 * (u.y + v.y) };
    const reach = Math.min(9, 2 + n * 0.12);
    const spots: Array<{ s: number; a: number; b: number }> = [];
    for (let a = -reach; a <= reach; a += 0.5) {
      for (let b = -reach; b <= reach; b += 0.5) {
        const cx = from.x + a * u.x + b * v.x;
        const cy = from.y + a * u.y + b * v.y;
        let ring = 0;
        let ink = this.tone(cx, cy) * 2;
        for (let i = -2; i <= 2; i++) {
          for (let j = -2; j <= 2; j++) {
            if (!i && !j) continue;
            const g = this.tone(cx + i * u.x + j * v.x, cy + i * u.y + j * v.y);
            if (Math.max(Math.abs(i), Math.abs(j)) === 1) ring += g;
            else ink += g;
          }
        }
        spots.push({ s: ring / 8 - ink / 18, a, b });
      }
    }
    spots.sort((p, q) => q.s - p.s);
    const out: Array<{ a: number; b: number }> = [];
    for (const p of spots) {
      if (out.every((q) => Math.hypot(p.a - q.a, p.b - q.b) > 1.6)) out.push(p);
      if (out.length === 4) break;
    }
    /* The small square sits three modules before the fourth corner on the diagonal. */
    const k = (n - 7) / (n - 10);
    return out.map(({ a, b }) => ({ x: flat.x + (a * u.x + b * v.x) * k * k, y: flat.y + (a * u.y + b * v.y) * k * k }));
  }

  /** Grey value between pixels. Outside the picture it is neither light nor dark. */
  private tone(x: number, y: number): number {
    const { w, gray } = this;
    const fx = x - 0.5;
    const fy = y - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= this.h - 1) return 128;
    const i = iy * w + ix;
    const a = fx - ix;
    const b = fy - iy;
    return (gray[i]! * (1 - a) + gray[i + 1]! * a) * (1 - b) + (gray[i + w]! * (1 - a) + gray[i + w + 1]! * a) * b;
  }

  /** How much lighter the light parts of the frame are than its dark parts. */
  private match(frame: Frame, m: Warp): number {
    let light = 0;
    let ink = 0;
    let lights = 0;
    for (const { x, y, on } of frame.marks) {
      const g = this.tone(px(m, x + 0.5, y + 0.5), py(m, x + 0.5, y + 0.5));
      if (on) ink += g;
      else {
        light += g;
        lights++;
      }
    }
    return light / lights - ink / (frame.marks.length - lights);
  }

  /** Moves the four corners a little at a time, as long as the frame fits better. */
  private settle(frame: Frame, start: Warp): Warp {
    const n = frame.n;
    const ends: Point[] = ([[3.5, 3.5], [n - 3.5, 3.5], [3.5, n - 3.5], [n - 3.5, n - 3.5]] as const).map(([x, y]) => ({ x: px(start, x, y), y: py(start, x, y) }));
    const module = Math.hypot(ends[1]!.x - ends[0]!.x, ends[1]!.y - ends[0]!.y) / (n - 7);
    let warp = start;
    let score = this.match(frame, warp);
    for (const part of [0.6, 0.3, 0.15]) {
      for (let round = 0; round < 3; round++) {
        let better = false;
        for (const p of ends) {
          for (const axis of ['x', 'y'] as const) {
            for (const way of [1, -1]) {
              const old = p[axis];
              p[axis] = old + way * part * module;
              const next = through(ends as [Point, Point, Point, Point], n);
              const s = this.match(frame, next);
              if (s > score) {
                score = s;
                warp = next;
                better = true;
              } else p[axis] = old;
            }
          }
        }
        if (!better) break;
      }
    }
    return warp;
  }

  private words(frame: Frame, warp: Warp): string | null {
    const { n } = frame;
    const tones = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let g = 0;
        for (const [a, b] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]] as const) g += this.tone(px(warp, x + a, y + b), py(warp, x + a, y + b));
        tones[y * n + x] = g / 5;
      }
    }
    /* A lamp in the glass makes one part of the code lighter: compare every module with its neighbours. */
    const level = around(tones, n, 4);
    const on = (x: number, y: number): boolean => tones[y * n + x]! < level[y * n + x]!;
    let mask = -1;
    let least = 8;
    const copies = formatSpots(n);
    for (let m = 0; m < 8; m++) {
      const bits = formatBits(m);
      let wrong = 0;
      for (const c of copies) c.forEach(([x, y], i) => (wrong += Number(on(x, y) !== (((bits >> i) & 1) === 1))));
      if (wrong < least) {
        least = wrong;
        mask = m;
      }
    }
    if (mask < 0) return null;
    const version = (n - 17) / 4;
    const total = codewords(version);
    const raw = new Uint8Array(total);
    let k = 0;
    for (const [x, y] of path(frame)) {
      if (k >= total * 8) break;
      if (on(x, y) !== MASKS[mask]!(x, y)) raw[k >> 3]! |= 128 >> (k & 7);
      k++;
    }
    return unwrap(raw, version);
  }
}

const fits = (a: number, b: number, c: number, d: number, e: number): boolean => {
  const m = (a + b + c + d + e) / 7;
  if (m < 1) return false;
  const loose = m * 0.7 + 0.5;
  return Math.abs(a - m) < loose && Math.abs(b - m) < loose && Math.abs(c - 3 * m) < loose * 1.8 && Math.abs(d - m) < loose && Math.abs(e - m) < loose;
};

/* The view of a flat thing from anywhere */

const px = (m: Warp, x: number, y: number): number => (m[0] * x + m[1] * y + m[2]) / (m[6] * x + m[7] * y + 1);
const py = (m: Warp, x: number, y: number): number => (m[3] * x + m[4] * y + m[5]) / (m[6] * x + m[7] * y + 1);

/** The warp that puts the middles of the three corners and of the missing fourth one where they were seen. */
function through([a, b, c, d]: [Point, Point, Point, Point], n: number): Warp {
  /* First for a unit square, then move and scale to 3.5 ... n - 3.5. */
  const sx = a.x - b.x - c.x + d.x;
  const sy = a.y - b.y - c.y + d.y;
  const dx1 = b.x - d.x;
  const dy1 = b.y - d.y;
  const dx2 = c.x - d.x;
  const dy2 = c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const m = [b.x - a.x + g * b.x, c.x - a.x + h * c.x, a.x, b.y - a.y + g * b.y, c.y - a.y + h * c.y, a.y, g, h];
  const s = 1 / (n - 7);
  const o = -3.5 * s;
  const w = 1 + (m[6]! + m[7]!) * o;
  return [m[0]! * s / w, m[1]! * s / w, (m[2]! + (m[0]! + m[1]!) * o) / w, m[3]! * s / w, m[4]! * s / w, (m[5]! + (m[3]! + m[4]!) * o) / w, m[6]! * s / w, m[7]! * s / w];
}

function area(p: Point[]): number {
  let a = 0;
  p.forEach((q, i) => {
    const r = p[(i + 1) % p.length]!;
    a += q.x * r.y - r.x * q.y;
  });
  return Math.abs(a) / 2;
}

/** Mean of the square of `2 r + 1` modules around each one. */
function around(v: Float32Array, n: number, r: number): Float32Array {
  const sum = new Float64Array((n + 1) * (n + 1));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) sum[(y + 1) * (n + 1) + x + 1] = v[y * n + x]! + sum[y * (n + 1) + x + 1]! + sum[(y + 1) * (n + 1) + x]! - sum[y * (n + 1) + x]!;
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [x0, x1, y0, y1] = [Math.max(0, x - r), Math.min(n, x + r + 1), Math.max(0, y - r), Math.min(n, y + r + 1)];
      out[y * n + x] = (sum[y1 * (n + 1) + x1]! - sum[y0 * (n + 1) + x1]! - sum[y1 * (n + 1) + x0]! + sum[y0 * (n + 1) + x0]!) / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/* Words: undo the interleaving, repair, and take the bytes out */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, v = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = v;
  LOG[v] = i;
  v = (v << 1) ^ (v > 127 ? 0x11d : 0);
}
const mul = (a: number, b: number): number => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);
const inv = (a: number): number => EXP[255 - LOG[a]!]!;

function unwrap(raw: Uint8Array, version: number): string | null {
  const blocks = BLOCKS[version - 1]!;
  const ec = EC[version - 1]!;
  const short = blocks - (raw.length % blocks);
  const length = Math.floor(raw.length / blocks) - ec;
  const parts = Array.from({ length: blocks }, (_, i) => new Uint8Array(length + (i < short ? 0 : 1) + ec));
  let k = 0;
  for (let i = 0; i <= length; i++) for (const p of parts) if (i < p.length - ec) p[i] = raw[k++]!;
  for (let i = 0; i < ec; i++) for (const p of parts) p[p.length - ec + i] = raw[k++]!;
  const data: number[] = [];
  for (const p of parts) {
    if (!repair(p, ec)) return null;
    data.push(...p.subarray(0, p.length - ec));
  }
  let at = 0;
  const get = (bits: number): number => {
    let v = 0;
    for (let i = 0; i < bits; i++, at++) v = v * 2 + (((data[at >> 3] ?? 0) >> (7 - (at & 7))) & 1);
    return v;
  };
  if (get(4) !== 4) return null;
  const size = get(version < 10 ? 8 : 16);
  if (at + size * 8 > data.length * 8) return null;
  return new TextDecoder().decode(Uint8Array.from({ length: size }, () => get(8)));
}

/** Reed-Solomon: corrects up to half as many bytes as there are check bytes. False if that is not enough. */
function repair(p: Uint8Array, ec: number): boolean {
  const check = (): number[] => Array.from({ length: ec }, (_, i) => p.reduce((v, b) => mul(v, EXP[i]!) ^ b, 0));
  const s = check();
  if (s.every((v) => !v)) return true;
  /* Berlekamp and Massey: the shortest rule that predicts every check from the ones before it. */
  let rule = [1];
  let last = [1];
  let errors = 0;
  let since = 1;
  let was = 1;
  for (let i = 0; i < ec; i++) {
    let d = s[i]!;
    for (let j = 1; j <= errors; j++) d ^= mul(rule[j] ?? 0, s[i - j]!);
    if (!d) {
      since++;
      continue;
    }
    const f = mul(d, inv(was));
    const next = rule.slice();
    last.forEach((c, j) => (next[j + since] = (next[j + since] ?? 0) ^ mul(f, c)));
    for (let j = 0; j < next.length; j++) next[j] ??= 0;
    if (2 * errors <= i) {
      last = rule;
      errors = i + 1 - errors;
      was = d;
      since = 1;
    } else since++;
    rule = next;
  }
  if (errors > ec / 2) return false;
  const value = (poly: number[], x: number): number => poly.reduceRight((v, c) => mul(v, x) ^ c, 0);
  const omega = Array.from({ length: ec }, (_, i) => {
    let v = 0;
    for (let j = 0; j <= i; j++) v ^= mul(s[j]!, rule[i - j] ?? 0);
    return v;
  });
  const slope = rule.map((_, i) => (i % 2 ? 0 : (rule[i + 1] ?? 0)));
  let fixed = 0;
  for (let i = 0; i < p.length; i++) {
    const x = EXP[(255 - i) % 255]!;
    if (value(rule, x)) continue;
    const d = value(slope, x);
    if (!d) return false;
    p[p.length - 1 - i]! ^= mul(EXP[i]!, mul(value(omega, x), inv(d)));
    fixed++;
  }
  return fixed === errors && check().every((v) => !v);
}
