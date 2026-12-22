import { Rng } from '../src/sim/math.ts';
import { qr } from '../src/ui/qr.ts';

/**
 * What a camera sees when somebody holds up a phone: a code on a lit screen, tilted, out of focus,
 * with noise, uneven light and a lamp mirrored in the glass. Made by code, so that a thousand
 * different hands can be tried on every machine.
 */
export interface Hold {
  /** Pixels per module at the middle of the code. */
  scale: number;
  /** Degrees. */
  roll: number;
  tilt: number;
  turn: number;
  /** Radius of the blur in pixels. */
  blur: number;
  noise: number;
  /** 0 none, 1 a lamp that washes out part of the code. */
  glare: number;
  /** Middle of the code, as a part of the picture. */
  x: number;
  y: number;
}

/** From easy to hard: `hard` 0 is a careful hand, 1 an impatient one. */
export function anyHold(rng: Rng, hard: number): Hold {
  const between = (a: number, b: number): number => a + (b - a) * rng.next();
  const wide = (v: number): number => between(-v, v);
  return {
    scale: between(5.5 - 2.6 * hard, 8 - 3 * hard),
    roll: wide(8 + 24 * hard),
    tilt: wide(6 + 26 * hard),
    turn: wide(6 + 26 * hard),
    blur: between(0.3, 0.7 + 0.9 * hard),
    noise: between(1, 4 + 6 * hard),
    glare: rng.next() < 0.3 + 0.4 * hard ? between(0.2, 0.4 + 0.5 * hard) : 0,
    x: 0.5 + wide(0.06 + 0.12 * hard),
    y: 0.5 + wide(0.06 + 0.08 * hard),
  };
}

/** Grey picture as RGBA, the way a canvas gives it. */
export function view(text: string, hold: Hold, w: number, h: number, seed: number): Uint8ClampedArray {
  const rng = new Rng(seed);
  const code = qr(text);
  const n = code.length;
  const quiet = 4;
  const rad = Math.PI / 180;
  const [r, a, b] = [hold.roll * rad, hold.tilt * rad, hold.turn * rad];
  /* Distance of the eye in modules: a phone at arm's length fills about a third of the picture. */
  const eye = (w * 0.9) / hold.scale;
  const cos = Math.cos;
  const sin = Math.sin;
  /* Rotation: first roll in the plane of the phone, then tilt around x, then turn around y. */
  const rx = [cos(b) * cos(r) + sin(b) * sin(a) * sin(r), -cos(b) * sin(r) + sin(b) * sin(a) * cos(r)];
  const ry = [cos(a) * sin(r), cos(a) * cos(r)];
  const rz = [-sin(b) * cos(r) + cos(b) * sin(a) * sin(r), sin(b) * sin(r) + cos(b) * sin(a) * cos(r)];
  /* pixel = middle + scale * eye * (R p) / (eye + z). Solved backwards for the point on the phone. */
  const f = hold.scale * eye;
  const mx = hold.x * w;
  const my = hold.y * h;
  const light = new Float32Array(w * h);
  const [wallX, wallY] = [rng.next() * 9, rng.next() * 9];
  const lampX = mx + (rng.next() - 0.5) * n * hold.scale;
  const lampY = my + (rng.next() - 0.5) * n * hold.scale;
  const lampR = n * hold.scale * (0.12 + 0.2 * rng.next());
  const shade = (rng.next() - 0.5) * 0.5;
  const half = n / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const X = (x + 0.5 - mx) / f;
      const Y = (y + 0.5 - my) / f;
      /* X (eye + z) = rx . p and Y (eye + z) = ry . p with z = rz . p */
      const a11 = rx[0]! - X * rz[0]!;
      const a12 = rx[1]! - X * rz[1]!;
      const a21 = ry[0]! - Y * rz[0]!;
      const a22 = ry[1]! - Y * rz[1]!;
      const det = a11 * a22 - a12 * a21;
      const u = (X * eye * a22 - a12 * Y * eye) / det + half;
      const v = (a11 * Y * eye - X * eye * a21) / det + half;
      let g: number;
      if (u > -quiet && v > -quiet && u < n + quiet && v < n + quiet) {
        const on = u >= 0 && v >= 0 && u < n && v < n && code[Math.floor(v)]![Math.floor(u)];
        g = on ? 24 : 232;
      } else if (u > -quiet - 5 && v > -quiet - 16 && u < n + quiet + 5 && v < n + quiet + 22) g = Math.abs(v - n - 11) < 1.6 && u > 2 && u < n - 2 && Math.floor(u) % 3 ? 205 : 38;
      else {
        /* Behind it: a hall with people. */
        g = 92 + 46 * Math.sin(x * 0.011 + wallX) * Math.cos(y * 0.017 + wallY) + 24 * Math.sin(x * 0.07 + y * 0.05) + (Math.floor(x / 47 + wallX) % 5 === 0 ? -40 : 0);
      }
      g *= 1 + shade * (x / w - 0.5) + shade * (y / h - 0.5);
      if (hold.glare) {
        const d = Math.hypot(x - lampX, (y - lampY) * 1.4) / lampR;
        g += (250 - g) * hold.glare * Math.exp(-d * d);
      }
      light[y * w + x] = g;
    }
  }
  soften(light, w, h, hold.blur);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    /* Two dice are close enough to a bell curve. */
    const v = light[i]! + (rng.next() + rng.next() - 1) * hold.noise * 2.4;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** A bell-shaped blur, first along the rows, then along the columns. */
function soften(v: Float32Array, w: number, h: number, sigma: number): void {
  const r = Math.ceil(sigma * 2.5);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b, 0);
  const line = new Float32Array(Math.max(w, h));
  const pass = (count: number, length: number, start: number, next: number): void => {
    for (let c = 0; c < count; c++) {
      const from = c * start;
      for (let i = 0; i < length; i++) {
        let s = 0;
        for (let j = -r; j <= r; j++) s += k[j + r]! * v[from + Math.max(0, Math.min(length - 1, i + j)) * next]!;
        line[i] = s / sum;
      }
      for (let i = 0; i < length; i++) v[from + i * next] = line[i]!;
    }
  };
  pass(h, w, w, 1);
  pass(w, h, 1, w);
}
