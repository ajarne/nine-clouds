import { Rng } from '../sim/math.ts';
import type { RGB } from './mood.ts';
import { hex } from './mood.ts';

/**
 * Low-poly scenery, modelled in code. Local axes: x right, y away from the viewer, z up, with the
 * island's lawn at z = 0. Triangles are flat shaded, so every face carries its own normal.
 */

export const LAMP_H = 100;
/** Position, normal, colour, origin, lamp and glow, two unused: four texels. */
export const MESH_FLOATS = 16;
export const GLIDER_FLOATS = 12;

type V3 = readonly [number, number, number];

const C = {
  grass: hex('#5f8f7c'),
  grass2: hex('#4c7b72'),
  grass3: hex('#79a584'),
  rock: hex('#7b7396'),
  rock2: hex('#645d84'),
  rock3: hex('#554f78'),
  wall: hex('#f3ead9'),
  band: hex('#d9604f'),
  stone: hex('#a9a3b8'),
  iron: hex('#39375a'),
  roof: hex('#b84f48'),
  tree: hex('#2f6a66'),
  tree2: hex('#3e8074'),
  trunk: hex('#6a4c4a'),
  house: hex('#efe2cc'),
  tile: hex('#5b6aa6'),
  window: hex('#ffcf7a'),
  sand: hex('#c9b58f'),
  paper: hex('#ffffff'),
  paperShade: hex('#c9d6f0'),
  keel: hex('#6f83bd'),
  tip: hex('#35c9d4'),
};

/** A sheet of paper shows its upper face even where the fold reverses the winding. */
function faceNormal(a: V3, b: V3, c: V3, paper = false): V3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  const scale = paper && nz < 0 ? -1 / l : 1 / l;
  return [nx * scale, ny * scale, nz * scale];
}

export class MeshBuilder {
  readonly data: number[] = [];
  private ox = 0;
  private oy = 0;
  private bob = 0;
  private lamp = 99;
  private glow = 0;

  place(x: number, y: number, bob: number, lamp: number): void {
    this.ox = x;
    this.oy = y;
    this.bob = bob;
    this.lamp = lamp < 0 ? 99 : lamp;
  }

  shine(glow: number): void {
    this.glow = glow;
  }

  tri(a: V3, b: V3, c: V3, col: RGB): void {
    const [nx, ny, nz] = faceNormal(a, b, c);
    for (const p of [a, b, c]) {
      this.data.push(p[0], p[1], p[2], nx, ny, nz, col[0], col[1], col[2], this.ox, this.oy, this.bob, this.lamp, this.glow, 0, 0);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, col: RGB): void {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }

  /** Side wall between two rings of equal size (counter-clockwise seen from above). */
  skirt(low: V3[], high: V3[], col: (i: number) => RGB): void {
    const n = low.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quad(low[i]!, low[j]!, high[j]!, high[i]!, col(i));
    }
  }

  cap(ring: V3[], centre: V3, col: (i: number) => RGB): void {
    for (let i = 0; i < ring.length; i++) this.tri(ring[i]!, ring[(i + 1) % ring.length]!, centre, col(i));
  }
}

function ring(n: number, r: number, z: number, cx = 0, cy = 0, turn = 0): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + turn) / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]);
  }
  return out;
}

function shade(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}

function cone(m: MeshBuilder, x: number, y: number, z: number, r: number, h: number, n: number, col: RGB, turn = 0): void {
  m.cap(ring(n, r, z, x, y, turn), [x, y, z + h], (i) => shade(col, 0.92 + 0.16 * (i % 2)));
}

function tree(m: MeshBuilder, rng: Rng, x: number, y: number, s: number): void {
  const col = rng.chance(0.5) ? C.tree : C.tree2;
  m.skirt(ring(5, 1.5 * s, 0, x, y), ring(5, 1.2 * s, 5 * s, x, y), () => C.trunk);
  const turn = rng.next();
  cone(m, x, y, 3.5 * s, 7.4 * s, 12 * s, 7, shade(col, 0.82), turn);
  cone(m, x, y, 9.5 * s, 5.6 * s, 10.5 * s, 7, col, turn + 0.5);
  cone(m, x, y, 15 * s, 3.7 * s, 9 * s, 7, shade(col, 1.16), turn);
}

function cottage(m: MeshBuilder, x: number, y: number, turn: number, s: number): void {
  const c = Math.cos(turn);
  const sn = Math.sin(turn);
  const at = (u: number, v: number, z: number): V3 => [x + (u * c - v * sn) * s, y + (u * sn + v * c) * s, z * s];
  const w = 9;
  const d = 6.5;
  const h = 9;
  const top = 15.5;
  const a = at(-w, -d, 0);
  const b = at(w, -d, 0);
  const e = at(w, d, 0);
  const f = at(-w, d, 0);
  const a2 = at(-w, -d, h);
  const b2 = at(w, -d, h);
  const e2 = at(w, d, h);
  const f2 = at(-w, d, h);
  m.quad(a, b, b2, a2, C.house);
  m.quad(b, e, e2, b2, shade(C.house, 0.94));
  m.quad(e, f, f2, e2, C.house);
  m.quad(f, a, a2, f2, shade(C.house, 0.94));
  const r1 = at(-w - 1, 0, top);
  const r2 = at(w + 1, 0, top);
  const o = 1.6;
  m.quad(at(-w - 1, -d - o, h - 1), at(w + 1, -d - o, h - 1), r2, r1, C.tile);
  m.quad(at(w + 1, d + o, h - 1), at(-w - 1, d + o, h - 1), r1, r2, shade(C.tile, 0.9));
  m.tri(b2, e2, at(w, 0, top - 0.8), C.house);
  m.tri(f2, a2, at(-w, 0, top - 0.8), C.house);
  m.shine(1);
  for (const u of [-4.6, 3.2]) {
    m.quad(at(u, -d - 0.15, 3), at(u + 3, -d - 0.15, 3), at(u + 3, -d - 0.15, 6.6), at(u, -d - 0.15, 6.6), C.window);
  }
  m.shine(0);
}

function lighthouse(m: MeshBuilder): void {
  const n = 12;
  m.skirt(ring(n, 19, -1), ring(n, 17.5, 6), () => C.stone);
  m.cap(ring(n, 17.5, 6), [0, 0, 6], () => shade(C.stone, 1.12));
  const bands = 5;
  const z0 = 6;
  const z1 = 84;
  const r0 = 12.6;
  const r1 = 8.4;
  for (let b = 0; b < bands; b++) {
    const a = b / bands;
    const c = (b + 1) / bands;
    m.skirt(
      ring(n, r0 + (r1 - r0) * a, z0 + (z1 - z0) * a),
      ring(n, r0 + (r1 - r0) * c, z0 + (z1 - z0) * c),
      () => (b % 2 ? C.band : C.wall),
    );
  }
  m.skirt(ring(n, 8.4, 84), ring(n, 13, 88), () => C.iron);
  m.skirt(ring(n, 13, 88), ring(n, 13, 90), () => shade(C.iron, 1.4));
  m.cap(ring(n, 13, 90), [0, 0, 90], () => shade(C.iron, 1.2));
  m.shine(2);
  m.skirt(ring(8, 7.2, 90), ring(8, 7.2, 106), () => C.window);
  m.shine(0);
  m.skirt(ring(8, 9.6, 105), ring(8, 8.2, 108), () => C.roof);
  m.cap(ring(8, 8.2, 108), [0, 0, 119], (i) => shade(C.roof, 0.95 + 0.12 * (i % 2)));
}

/** Fills the band between an outer and an inner ring that have different numbers of corners. */
function zip(m: MeshBuilder, outer: V3[], inner: V3[], col: () => RGB): void {
  const ang = (p: V3): number => Math.atan2(p[1], p[0]);
  const turn = (from: number, to: number): number => {
    const d = (to - from) % (Math.PI * 2);
    return d < 0 ? d + Math.PI * 2 : d;
  };
  const start = ang(outer[0]!);
  let j0 = 0;
  for (let j = 1; j < inner.length; j++) if (turn(start, ang(inner[j]!)) < turn(start, ang(inner[j0]!))) j0 = j;
  const n = outer.length;
  const k = inner.length;
  let i = 0;
  let j = 0;
  while (i < n || j < k) {
    const a = outer[i % n]!;
    const b = inner[(j0 + j) % k]!;
    const na = outer[(i + 1) % n]!;
    const nb = inner[(j0 + j + 1) % k]!;
    const stepOuter = j >= k || (i < n && (i + 1) / n <= (j + 1) / k);
    if (stepOuter) {
      m.tri(a, na, b, col());
      i++;
    } else {
      m.tri(a, nb, b, col());
      j++;
    }
  }
}

/** A floating island. `r` is roughly the lawn's radius. */
export function island(m: MeshBuilder, rng: Rng, r: number, opts: { lighthouse: boolean; houses: number; trees: number }): void {
  const n = 15;
  const wob: number[] = [];
  for (let i = 0; i < n; i++) wob.push(rng.range(0.84, 1.14));
  const smooth = wob.map((w, i) => (w * 2 + wob[(i + 1) % n]! + wob[(i + n - 1) % n]!) / 4);
  const level = (k: number, z: number, jz: number, seed: number): V3[] =>
    smooth.map((w, i) => {
      const a = (i / n) * Math.PI * 2;
      const q = r * k * (w + 0.1 * Math.sin(i * 2.3 + seed));
      return [Math.cos(a) * q, Math.sin(a) * q * 0.94, z + jz * Math.sin(i * 1.7 + seed * 2.1)] as V3;
    });
  const lawn = level(0.97, 0, 0, 0);
  const lip = level(1.02, -4.5, 0.8, 0);
  const rim = level(0.95, -9, 2, 1);
  const mid = level(0.78, -42, 9, 2);
  const low = level(0.45, -92, 16, 3);
  /* Lawn: two loose inner rings and random greens, so no pattern radiates from the middle. */
  const green = (): RGB => {
    const k = rng.next();
    return shade(k < 0.34 ? C.grass : k < 0.7 ? C.grass2 : C.grass3, rng.range(0.94, 1.08));
  };
  const loose = (count: number, k: number, z: number): V3[] => {
    const out: V3[] = [];
    for (let i = 0; i < count; i++) {
      const a = ((i + rng.range(-0.28, 0.28)) / count) * Math.PI * 2;
      const q = r * k * rng.range(0.84, 1.14);
      out.push([Math.cos(a) * q, Math.sin(a) * q * 0.94, z + rng.range(0, 1.4)]);
    }
    return out;
  };
  const r1 = loose(9, 0.64, 1.2);
  const r2 = loose(5, 0.3, 2);
  zip(m, lawn, r1, green);
  zip(m, r1, r2, green);
  m.cap(r2, [rng.range(-4, 4), rng.range(-4, 4), 2.4], green);
  m.skirt(lip, lawn, () => shade(C.grass, 0.92));
  m.skirt(rim, lip, () => shade(C.grass2, 0.7));
  m.skirt(mid, rim, (i) => (i % 2 ? C.rock : C.rock2));
  m.skirt(low, mid, (i) => (i % 2 ? C.rock2 : C.rock3));
  const tip: V3 = [rng.range(-0.1, 0.1) * r, 0, -132 - rng.range(0, 34)];
  for (let i = 0; i < n; i++) m.tri(low[(i + 1) % n]!, low[i]!, tip, C.rock3);

  if (opts.lighthouse) lighthouse(m);
  const taken: Array<[number, number, number]> = opts.lighthouse ? [[0, 0, 22]] : [];
  const spot = (gap: number): [number, number] | null => {
    for (let t = 0; t < 22; t++) {
      const a = rng.range(0, Math.PI * 2);
      const q = Math.sqrt(rng.range(0.08, 0.66)) * r;
      const x = Math.cos(a) * q;
      const y = Math.sin(a) * q * 0.9;
      if (taken.every(([tx, ty, tr]) => Math.hypot(tx - x, ty - y) > tr + gap)) return [x, y];
    }
    return null;
  };
  for (let i = 0; i < opts.houses; i++) {
    const p = spot(12);
    if (!p) continue;
    cottage(m, p[0], p[1], rng.range(-0.5, 0.5), rng.range(0.95, 1.15));
    taken.push([p[0], p[1], 13]);
  }
  for (let i = 0; i < opts.trees; i++) {
    const p = spot(5);
    if (!p) continue;
    tree(m, rng, p[0], p[1], rng.range(0.7, 1.15));
    taken.push([p[0], p[1], 6]);
  }
  for (let i = 0; i < 3; i++) {
    const p = spot(3);
    if (!p) continue;
    const s = rng.range(2, 4);
    cone(m, p[0], p[1], -0.5, s, s * 1.1, 5, C.stone, rng.next());
  }
}

/** Little rocks that keep an island company. */
export function pebble(m: MeshBuilder, rng: Rng, r: number): void {
  const n = 7;
  const top = ring(n, r, 0, 0, 0, rng.next()).map(([x, y, z]) => [x * rng.range(0.8, 1.2), y * rng.range(0.8, 1.2), z] as V3);
  const low = top.map(([x, y]) => [x * 0.6, y * 0.6, -r * 1.1] as V3);
  m.cap(top, [0, 0, r * 0.12], (i) => (i % 2 ? C.grass : C.grass2));
  m.skirt(low, top, (i) => (i % 2 ? C.rock : C.rock2));
  for (let i = 0; i < n; i++) m.tri(low[(i + 1) % n]!, low[i]!, [0, 0, -r * 2.1], C.rock3);
}

/** Paper glider, nose along +x, about one unit long. Layout: position, normal, colour, three unused. */
export function gliderMesh(): number[] {
  const out: number[] = [];
  const tri = (a: V3, b: V3, c: V3, col: RGB): void => {
    const [nx, ny, nz] = faceNormal(a, b, c, true);
    for (const p of [a, b, c]) out.push(...p, nx, ny, nz, ...col, 0, 0, 0);
  };
  const nose: V3 = [0.64, 0, 0.0];
  const keel: V3 = [-0.34, 0, -0.2];
  for (const s of [1, -1]) {
    const fold: V3 = [-0.46, 0.1 * s, 0.03];
    const tip: V3 = [-0.52, 0.47 * s, 0.12];
    const back: V3 = [-0.4, 0.29 * s, 0.08];
    tri(nose, keel, fold, C.keel);
    tri(nose, fold, back, s > 0 ? C.paper : C.paperShade);
    tri(nose, back, tip, s > 0 ? C.paper : C.paperShade);
    /* Coloured wing tips so that the squad reads as one team. */
    tri([-0.22, 0.302 * s, 0.08], back, tip, C.tip);
  }
  return out;
}
