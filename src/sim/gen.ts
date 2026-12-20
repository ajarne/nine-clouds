import { compileField, type Board, type Lamp } from './field.ts';
import { TAU, Rng, datan2, dsin, mix32 } from './math.ts';
import { buildPath, pathAt, type Path, type PathPoint } from './path.ts';
import { BOARD_W, SPEED } from './rules.ts';

/**
 * Boards are assembled from a few kinds of threat and then judged by the bots (see judge.ts).
 * The generator only promises that the geometry is tidy; whether a board is fair and interesting
 * is decided by playing it.
 */

/** Height at which the squad crosses from one board into the next. */
export const GATE_Y = [470, 430, 480, 440] as const;

const HALF_WIDTH_AT_PATH = 48;
const EDGE = 78;
const TOP = 132;
const BOTTOM = 742;
const LAMP_TO_PATH = 168;
const ISLAND_DROP = 66;
const ISLAND_TO_PATH = 118;
const LAMP_GAP_X = 205;
const LAMP_GAP_Y = 215;

function at(p: Path, s: number): PathPoint {
  return pathAt(p, s, 0, { x: 0, y: 0, tx: 1, ty: 0 });
}

function pathDist(p: Path, x: number, y: number): number {
  let best = 1e9;
  for (let i = 0; i < p.n; i += 3) {
    const dx = p.x[i]! - x;
    const dy = p.y[i]! - y;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

class Builder {
  readonly rng: Rng;
  readonly path: Path;
  readonly level: number;
  readonly lamps: Lamp[] = [];

  constructor(rng: Rng, path: Path, level: number) {
    this.rng = rng;
    this.path = path;
    this.level = level;
  }

  fits(x: number, y: number): boolean {
    if (x < EDGE || x > BOARD_W - EDGE || y < TOP || y > BOTTOM) return false;
    if (pathDist(this.path, x, y) < LAMP_TO_PATH) return false;
    if (pathDist(this.path, x, y + ISLAND_DROP) < ISLAND_TO_PATH) return false;
    for (const l of this.lamps) {
      const dx = Math.abs(l.x - x);
      const dy = Math.abs(l.y - y);
      if (dx < LAMP_GAP_X && dy < LAMP_GAP_Y) return false;
    }
    return true;
  }

  /** A lamp at (x, y) whose beam passes through (px, py), which it should cover about evenly. */
  lamp(x: number, y: number, px: number, py: number, width = 1): Lamp {
    const dx = px - x;
    const dy = py - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const half = datan2(HALF_WIDTH_AT_PATH * width, d);
    return {
      x: Math.round(x),
      y: Math.round(y),
      base: datan2(dy, dx),
      amp: 0,
      omega: 0,
      phase: 0,
      half: Math.min(0.2, Math.max(0.075, half)),
      range: Math.min(900, d + 230),
    };
  }

  /** Lets a lamp swing so that it points where it does now at the moment the squad flies by. */
  swing(l: Lamp, s: number, opts: { amp: [number, number]; period: [number, number]; miss?: boolean }): Lamp {
    const r = this.rng;
    const amp = r.range(opts.amp[0], opts.amp[1]);
    const omega = TAU / r.range(opts.period[0], opts.period[1]);
    const t = s / SPEED[this.level]!;
    let theta = r.range(-0.9, 0.9) + (r.chance(0.5) ? TAU / 2 : 0);
    const target = l.base;
    l.base = target - amp * dsin(theta);
    if (opts.miss) theta += TAU / 2;
    l.amp = amp;
    l.omega = omega;
    l.phase = theta - omega * t;
    return l;
  }

  tryPlace(tries: number, make: () => [number, number] | null): [number, number] | null {
    for (let i = 0; i < tries; i++) {
      const p = make();
      if (p && this.fits(p[0], p[1])) return p;
    }
    return null;
  }

  /** One lamp watching the path at s. */
  single(s: number, side = this.rng.sign()): Lamp | null {
    const g = at(this.path, s);
    const r = this.rng;
    const pos = this.tryPlace(24, () => {
      const d = r.range(230, 430);
      const lean = r.range(-0.75, 0.75);
      const nx = -g.ty * side;
      const ny = g.tx * side;
      return [g.x + nx * d + g.tx * d * lean, g.y + ny * d + g.ty * d * lean];
    });
    if (!pos) return null;
    const l = this.lamp(pos[0], pos[1], g.x, g.y);
    this.lamps.push(l);
    return l;
  }

  /** Two lamps whose beams meet on the path itself: the obvious double. */
  cross(s: number): Lamp[] | null {
    const side = this.rng.sign();
    const a = this.single(s, side);
    if (!a) return null;
    const b = this.single(s + this.rng.range(-18, 18), this.rng.chance(0.75) ? -side : side);
    if (!b) return null;
    return [a, b];
  }

  /**
   * Lamps whose beams meet off the path, at X, and then spread out to different points on it.
   * One cloud at X, held long enough, does the work of one cloud per crossing.
   */
  fan(gates: number[]): Lamp[] | null {
    const r = this.rng;
    const mid = gates.reduce((a, b) => a + b, 0) / gates.length;
    const g = at(this.path, mid);
    const side = r.sign();
    for (let tries = 0; tries < 16; tries++) {
      const off = r.range(95, 215);
      const along = r.range(-70, 70);
      const X = g.x - g.ty * side * off + g.tx * along;
      const Y = g.y + g.tx * side * off + g.ty * along;
      const made: Lamp[] = [];
      const keep = this.lamps.length;
      for (const s of gates) {
        const p = at(this.path, s);
        const dx = X - p.x;
        const dy = Y - p.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const pos = this.tryPlace(7, () => {
          const back = r.range(120, 360);
          return [X + (dx / d) * back, Y + (dy / d) * back];
        });
        if (!pos) break;
        const l = this.lamp(pos[0], pos[1], p.x, p.y);
        this.lamps.push(l);
        made.push(l);
      }
      if (made.length === gates.length) return made;
      this.lamps.length = keep;
    }
    return null;
  }

  /** A lamp that looks straight down a stretch of the path. */
  lane(s: number): Lamp | null {
    const r = this.rng;
    const g = at(this.path, s);
    const dir = r.chance(0.7) ? 1 : -1;
    const pos = this.tryPlace(14, () => {
      const d = r.range(260, 430);
      const wobble = r.range(-0.2, 0.2);
      return [
        g.x + dir * (g.tx * d - g.ty * d * wobble),
        g.y + dir * (g.ty * d + g.tx * d * wobble),
      ];
    });
    if (!pos) return null;
    const l = this.lamp(pos[0], pos[1], g.x, g.y, 0.85);
    this.lamps.push(l);
    return l;
  }
}

function makePath(rng: Rng, level: number): Path {
  const y0 = GATE_Y[level]!;
  const y1 = GATE_Y[level + 1]!;
  const sway = [125, 190, 205][level]!;
  let dir = rng.sign();
  const pts: Array<[number, number]> = [[0, y0]];
  for (let i = 1; i <= 3; i++) {
    const x = 400 * i + rng.range(-55, 55);
    const mid = y0 + ((y1 - y0) * i) / 4;
    pts.push([x, Math.min(690, Math.max(215, mid + dir * rng.range(0.45, 1) * sway))]);
    if (rng.chance(0.85)) dir = -dir;
  }
  pts.push([BOARD_W, y1]);
  return buildPath(pts);
}

/** Builds the board for this seed, or null if the pieces did not fit together. */
export function makeBoard(seed: number, level: number): Board | null {
  const rng = new Rng(mix32(seed, 0x51ab + level * 7919));
  const path = makePath(rng, level);
  const b = new Builder(rng, path, level);
  const L = path.len;
  const u = (f: number, jitter = 22): number => L * f + rng.range(-jitter, jitter);

  let ok = false;
  if (level === 0) {
    /* Dusk. Lamps hold still. First a single light, then a shape that rewards a second look. */
    const plan = rng.int(0, 2);
    const first = b.single(u(0.31));
    if (first) {
      if (plan === 0) ok = !!b.cross(u(0.66));
      else if (plan === 1) ok = !!b.fan([u(0.58), u(0.74)]);
      else ok = !!b.fan([u(0.54), u(0.67)]) && rng.chance(0.5);
    }
  } else if (level === 1) {
    /* Night. The lamps start to swing. */
    const plan = rng.int(0, 4);
    const swing = (l: Lamp | null, s: number, miss = false): boolean => {
      if (!l) return false;
      b.swing(l, s, { amp: [0.3, 0.62], period: [6.5, 10], miss });
      return true;
    };
    if (plan === 0) {
      const s = u(0.29);
      const f = [u(0.46), u(0.6)];
      const t = u(0.78);
      ok = swing(b.single(s), s) && !!b.fan(f) && swing(b.single(t), t);
    } else if (plan === 1) {
      const f = [u(0.29), u(0.43)];
      const s = u(0.6);
      const d = u(0.78);
      ok = !!b.fan(f) && swing(b.single(s), s, true) && !!b.cross(d);
    } else if (plan === 2) {
      const s = u(0.28);
      const c = u(0.48);
      const f = [u(0.66), u(0.8)];
      const pair = b.single(s) && b.cross(c);
      ok = !!pair && swing(pair[0]!, c) && !!b.fan(f);
    } else if (plan === 3) {
      const f = [u(0.3), u(0.45)];
      const fan = b.fan(f);
      const s = u(0.63);
      const t = u(0.79);
      ok = !!fan && swing(fan[1]!, f[1]!) && swing(b.single(s), s) && !!b.single(t);
    } else {
      const s = u(0.3);
      const l = u(0.5);
      const t = u(0.7);
      const c = u(0.8);
      ok = !!b.single(s) && !!b.lane(l) && swing(b.single(t), t) && !!b.single(c);
    }
  } else {
    /* Dawn. Everything at once. */
    const plan = rng.int(0, 4);
    const swing = (l: Lamp | null, s: number, miss = false): boolean => {
      if (!l) return false;
      b.swing(l, s, { amp: [0.3, 0.7], period: [5.5, 9], miss });
      return true;
    };
    if (plan === 0) {
      const f = [u(0.27), u(0.37), u(0.47)];
      const s = u(0.64);
      const g = u(0.79);
      ok = !!b.fan(f) && swing(b.single(s), s) && !!b.cross(g);
    } else if (plan === 1) {
      const c = u(0.28);
      const f = [u(0.48), u(0.61)];
      const t = u(0.79);
      const fan = b.cross(c) && b.fan(f);
      ok = !!fan && swing(fan[0]!, f[0]!) && swing(b.single(t), t);
    } else if (plan === 2) {
      const s = u(0.27);
      const f = [u(0.45), u(0.55), u(0.65)];
      const t = u(0.81);
      ok = swing(b.single(s), s) && !!b.fan(f) && swing(b.single(t), t);
    } else if (plan === 3) {
      const f = [u(0.27), u(0.4)];
      const g = [u(0.6), u(0.75)];
      const one = b.fan(f);
      const two = one && b.fan(g);
      ok = !!one && !!two && swing(one[0]!, f[0]!) && swing(two[1]!, g[1]!);
    } else {
      const l = u(0.32);
      const c = u(0.52);
      const f = [u(0.69), u(0.82)];
      const pair = b.lane(l) && b.cross(c);
      ok = !!pair && swing(pair[1]!, c) && !!b.fan(f);
    }
  }
  if (!ok) return null;
  const board: Board = { level, seed, path, lamps: b.lamps };
  return entryIsDark(board) ? board : null;
}

/** No light may reach the gateways, because the squad is between two boards there. */
function entryIsDark(board: Board): boolean {
  const f = compileField([board], false);
  for (let n = 0; n < f.ticks; n++) {
    for (let p = f.pairStart[n]!; p < f.pairStart[n + 1]!; p++) {
      const i = f.pairGlider[p]!;
      const x = f.gx[i * f.ticks + n]!;
      if (x < 235 || x > BOARD_W - 130) return false;
    }
  }
  return true;
}
