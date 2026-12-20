import type { Sky } from '../sim/sky.ts';
import { lampAngle, type Field } from '../sim/field.ts';
import { Rng, mix32 } from '../sim/math.ts';
import {
  BOARDS,
  BOARD_H,
  BOARD_W,
  CLOUD_BLOCK,
  CLOUD_FADE,
  CLOUD_GROW,
  DT,
  FORM_BACK,
  FORM_SIDE,
  HOME_RUN,
  RELIGHT_TIME,
  SQUAD,
  cloudSize,
} from '../sim/rules.ts';
import { GROUNDED, HOME, type Run } from '../sim/run.ts';
import { ARC, DASH, DISC, GLOW, RING, SHADE } from './batch.ts';
import { hex, type RGB } from './mood.ts';
import type { CloudView, Frame, LampView, Renderer } from './renderer.ts';
import type { View } from './view.ts';

const PAPER: RGB = hex('#ffffff');
const TRAIL: RGB = hex('#b9f3f7');
const DOT: RGB = hex('#e6ecff');
const AMBER: RGB = hex('#ffb84d');
const AMBER_HOT: RGB = hex('#fff1cf');
const INK: RGB = hex('#121633');
const SHADOW: RGB = [0.01, 0.01, 0.05];
const LAMP_GLOW: RGB = hex('#ffd690');

export const GLIDER_SIZE = 50;

/** Screen centres, left to right: title, three skies, home. */
const TITLE_X = -BOARD_W / 2;
export const HOME_X = BOARDS * BOARD_W + BOARD_W / 2;
const TITLE_LAMPS = [
  [-1452, 640],
  [-148, 640],
] as const;
const HOME_AT = { x: BOARDS * BOARD_W + HOME_RUN - 70, y: 458, r: 290 };

export interface Cursor {
  x: number;
  y: number;
  radius: number;
  strength: number;
  /** 0 cool .. 1 right at a lamp, where clouds burn off. */
  heat: number;
  /** True for the big ninth cloud. */
  ninth: boolean;
  /** Lights a cloud here would stop at this moment. */
  cuts: number;
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Pose {
  x: number;
  y: number;
  tx: number;
  ty: number;
}

/** Turns the state of a run into pictures. Holds no game logic and never writes to the run. */
export class Stage {
  readonly r: Renderer;
  readonly view: View;
  field: Field | null = null;
  readonly liningAt = new Map<number, number>();
  /** Camera shake in board units; decays by itself. */
  shake = 0;
  readonly frame: Frame = {
    time: 0,
    mood: 0,
    gliders: [],
    lamps: [],
    clouds: [],
    letters: null,
    exposure: 1,
    colour: 1.06,
    whiteout: 0,
  };
  private lampOf: Array<{ board: number; index: number }> = [];
  private pan: number[] = [];

  constructor(r: Renderer, view: View) {
    this.r = r;
    this.view = view;
    for (let i = 0; i < SQUAD; i++) {
      this.frame.gliders.push({ x: 0, y: 0, tx: 1, ty: 0, roll: 0, scale: GLIDER_SIZE, alpha: 0, lit: 0, top: false });
    }
  }

  setSky({ field, seeds }: Sky): void {
    const seed = seeds[0]! * 31 + seeds[1]!;
    this.field = field;
    this.lampOf = [];
    field.boards.forEach((b, board) => b.lamps.forEach((_, index) => this.lampOf.push({ board, index })));
    this.r.setScenery(field, seed, TITLE_LAMPS, this.decorate(field, seed));
    /* The camera moves on at the last moment, so the squad is never out of sight. */
    this.pan = [];
    for (let k = 0; k < field.boards.length; k++) {
      let n = field.enter[k]!;
      while (n < field.ticks - 1 && field.gx[n]! < (k + 1) * BOARD_W - 62) n++;
      this.pan.push(n);
    }
    this.liningAt.clear();
  }

  /** Where the camera looks at tick n. The whole flight is one long move to the right. */
  cameraAt(n: number): number {
    let x = this.titleX + (BOARD_W / 2 - this.titleX) * smooth(-18, 140, n);
    this.pan.forEach((p, k) => {
      const last = k === this.pan.length - 1;
      x += (last ? this.homeX - (HOME_X - BOARD_W) : BOARD_W) * smooth(p, p + (last ? 190 : 140), n);
    });
    return x;
  }

  moodAt(camX: number): number {
    return Math.max(0, Math.min(3, (camX - BOARD_W / 2) / BOARD_W));
  }

  /** Islands without a lighthouse fill the empty corners, well away from path and lamps. */
  private decorate(field: Field, seed: number): Array<[number, number, number]> {
    const out: Array<[number, number, number]> = [
      [-1490, 436, 15],
      [-128, 404, 12],
      [-1500, 190, 46],
      [-1360, 96, 13],
      [-92, 200, 52],
      [-214, 92, 14],
      /* The lower left corner at home stays empty: the advice after a flight is written there. */
      [5000, 190, 48],
      [5180, 112, 13],
      [4880, 420, 15],
      [6352, 806, 48],
      [6330, 96, 15],
    ];
    const rng = new Rng(mix32(seed, 4242));
    const clear = (x: number, y: number, r: number): boolean => {
      for (let j = 0; j < field.lampCount; j++) {
        const dx = Math.abs(field.lampX[j]! - x);
        const dy = field.lampY[j]! - y;
        /* Below the lamp is its island, on upright and on turned boards. */
        if (dx < 92 + r && dy < 100 + r && dy > -150 - r) return false;
        if (Math.abs(dy) < 92 + r && field.lampX[j]! - x < 150 + r && field.lampX[j]! - x > -100 - r) return false;
      }
      for (const [a, b, c] of out) if (Math.hypot(a - x, b - y) < c + r + 60) return false;
      for (let n = 0; n < field.ticks; n += 12) {
        if (Math.hypot(field.gx[n]! - x, field.gy[n]! - y) < 92 + r) return false;
      }
      return true;
    };
    for (let k = 0; k < field.boards.length; k++) {
      let big = 0;
      let small = 0;
      for (let t = 0; t < 160 && (big < 2 || small < 5); t++) {
        const wantBig = big < 2 && (t % 3 === 0 || small >= 5);
        const r = wantBig ? rng.range(42, 62) : rng.range(10, 20);
        const x = k * BOARD_W + rng.range(40, BOARD_W - 40);
        const y = rng.chance(0.5) ? rng.range(96, 250) : rng.range(650, BOARD_H - 30);
        if (!clear(x, y, r)) continue;
        out.push([x, y, r]);
        if (wantBig) big++;
        else small++;
      }
    }
    return out;
  }

  /** Where the camera rests on the title: on a tall screen a little lower, to leave room for the small print. */
  get titleX(): number {
    return this.view.turned ? TITLE_X - 120 : TITLE_X;
  }

  /** Where the camera rests at home: on a tall screen the cloud belongs in the upper half. */
  get homeX(): number {
    return this.view.turned ? HOME_X - 730 : HOME_X;
  }

  begin(time: number, camX: number): void {
    const c = this.r.canvas;
    this.view.resize(c.width, c.height);
    this.view.update();
    this.r.under.clear();
    this.r.light.clear();
    this.r.over.clear();
    const f = this.frame;
    f.time = time;
    f.mood = this.moodAt(camX);
    f.letters = null;
    f.clouds.length = 0;
    f.exposure = 1;
    f.whiteout = 0;
    this.shake *= 0.88;
    this.view.camX = camX + this.shake * Math.sin(time * 71);
    this.view.camY = BOARD_H / 2 + this.shake * Math.cos(time * 57);
    for (const g of f.gliders) {
      g.alpha = 0;
      g.lit = 0;
      g.top = false;
    }
  }

  end(): void {
    this.r.render(this.frame, this.view);
  }

  /** Lamps at tick `n` (may be fractional), plus the two of the title picture. `since` = seconds since the start of the flight. */
  lamps(n: number, run: Run | null, time: number, titleOn: number, since = 9): void {
    const f = this.field!;
    const out = this.frame.lamps;
    const want = f.lampCount + TITLE_LAMPS.length;
    while (out.length < want) out.push({ x: 0, y: 0, angle: 0, half: 0, range: 0, on: 0 });
    out.length = want;
    for (let j = 0; j < f.lampCount; j++) {
      const { board, index } = this.lampOf[j]!;
      const lamp = f.boards[board]!.lamps[index]!;
      const v = out[j]!;
      v.x = f.lampX[j]!;
      v.y = f.lampY[j]!;
      v.angle = lampAngle(lamp, (n - f.enter[board]!) * DT);
      v.half = lamp.half;
      v.range = lamp.range;
      const wake = f.lampOn[j]! + 6 + index * 16;
      let on = smooth(wake, wake + 60, n) * (1 - smooth(f.lampOff[j]! - 20, f.lampOff[j]! + 60, n));
      /* The first sky lights up one lamp after the other while it slides into view. */
      if (board === 0) on *= smooth(0.4 + index * 0.14, 0.8 + index * 0.14, since);
      if (run) {
        const left = (run.darkUntil[j]! - n) * DT;
        if (left > 0) {
          const since = RELIGHT_TIME - left;
          const flash = Math.exp(-since * 16) * 2.4;
          const back = smooth(0.55, 0, left) * (0.55 + 0.45 * Math.sin(time * 34 + j));
          on *= Math.max(flash, back * 0.5, 0.03);
        }
      }
      v.on = on;
      this.halo(v);
      if (lamp.amp > 0 && on > 0.02) this.swing(v, lamp.base, lamp.amp, lamp.range);
    }
    TITLE_LAMPS.forEach(([x, y], k) => {
      const v = out[f.lampCount + k]!;
      v.x = x;
      v.y = y;
      const a = -0.36 + 0.21 * Math.sin(time * 0.36 + k * 1.9) + 0.05 * Math.sin(time * 0.83 + k);
      v.angle = k ? Math.PI - a : a;
      v.half = 0.092;
      v.range = 1500;
      v.on = titleOn;
      this.halo(v);
    });
  }

  private halo(v: LampView): void {
    if (v.on > 0.01) this.r.light.put(GLOW, v.x, v.y, 92, LAMP_GLOW, 0.85 * v.on, 0, 0, 0);
  }

  /** Small amber ticks show how far a moving light will swing. */
  private swing(v: LampView, base: number, amp: number, range: number): void {
    const r = Math.min(150, range * 0.3);
    const n = Math.max(3, Math.round(amp * 7));
    for (let i = -n; i <= n; i++) {
      const a = base + (amp * i) / n;
      const end = Math.abs(i) === n;
      const near = Math.exp(-Math.pow((a - v.angle) / 0.16, 2));
      this.r.under.put(
        DISC,
        v.x + Math.cos(a) * r,
        v.y + Math.sin(a) * r,
        end ? 4.2 : 2.3 + 1.5 * near,
        LAMP_GLOW,
        (end ? 0.85 : 0.4 + 0.5 * near) * Math.min(1, v.on),
        0,
        0,
        1,
      );
    }
  }

  /** Title picture: the squad circles the lettering. */
  private titlePose(i: number, time: number): Pose {
    const at = (back: number): [number, number] => {
      const a = time * 0.27 - back / 640;
      const s = Math.sin(a);
      if (this.view.turned) return [TITLE_X + Math.cos(a) * 285, BOARD_H / 2 + s * 385];
      /* Flatter at the bottom: between the lettering and the words below it. */
      return [TITLE_X + Math.cos(a) * 690, 398 + s * (286 - 32 * s) + 24 * Math.sin(a * 3)];
    };
    const b = FORM_BACK[i]! * 1.15;
    const [x0, y0] = at(b + 3);
    const [x1, y1] = at(b - 3);
    const d = Math.hypot(x1 - x0, y1 - y0) || 1;
    const tx = (x1 - x0) / d;
    const ty = (y1 - y0) / d;
    const side = FORM_SIDE[i]!;
    return { x: (x0 + x1) / 2 - ty * side, y: (y0 + y1) / 2 + tx * side, tx, ty };
  }

  titleSquad(time: number): void {
    for (let i = 0; i < SQUAD; i++) {
      const p = this.titlePose(i, time);
      this.place(i, p, 0.28 + Math.sin(time * 2.1 + i * 1.7) * 0.08, time);
      this.frame.gliders[i]!.top = true;
      const q: Pose[] = [];
      for (let s = 0; s <= 12; s++) q.push(this.titlePose(i, time - 0.10 - s * 0.085));
      for (let s = 0; s < 12; s++) this.ribbon(q[s]!, q[s + 1]!, s / 12, (s + 1) / 12, 1);
    }
  }

  private ribbon(a: Pose, b: Pose, u0: number, u1: number, alpha: number): void {
    const w = (u: number): number => 4.6 * (1 - u) + 1.2;
    const k = (u: number): number => alpha * 0.9 * (1 - u) * (1 - 0.5 * u);
    this.r.under.ribbon(a.x, a.y, -a.ty, a.tx, w(u0), k(u0), b.x, b.y, -b.ty, b.tx, w(u1), k(u1), TRAIL, 0.5);
  }

  private place(i: number, p: Pose, roll: number, time: number): void {
    const g = this.frame.gliders[i]!;
    g.x = p.x;
    g.y = p.y;
    g.tx = p.tx;
    g.ty = p.ty;
    g.roll = roll;
    g.scale = GLIDER_SIZE * (1 + 0.02 * Math.sin(time * 1.9 + i * 2.3));
    g.alpha = 1;
    g.lit = 0;
  }

  /** Position of glider i at fractional tick n, with no regard to what happened to it. */
  private flightPose(i: number, n: number): Pose {
    const f = this.field!;
    const N = f.ticks;
    const base = i * N;
    if (n <= 0) return { x: f.gx[base]! + n * 0.95, y: f.gy[base]!, tx: 1, ty: 0 };
    const j = Math.min(N - 2, Math.floor(n));
    const q = Math.min(1, n - j);
    return {
      x: f.gx[base + j]! + (f.gx[base + j + 1]! - f.gx[base + j]!) * q,
      y: f.gy[base + j]! + (f.gy[base + j + 1]! - f.gy[base + j]!) * q,
      tx: f.gtx[base + j]!,
      ty: f.gty[base + j]!,
    };
  }

  /**
   * Squad, trails and warning rings for a run at fractional tick `n`. `join` is given while the
   * squad is still on its way from the title picture into the first sky, and `trails` fades them in.
   */
  squad(run: Run, n: number, time: number, join: { titleTime: number; amount: number } | null, trails = 1): void {
    const f = this.field!;
    const { under, light, over } = this.r;
    for (let i = 0; i < SQUAD; i++) {
      const st = run.status[i]!;
      const stop = st === GROUNDED ? run.groundedAt[i]! : st === HOME ? run.homeAt[i]! : Infinity;
      const at = Math.min(n, stop);
      const p = this.flightPose(i, at);
      const a = this.flightPose(i, Math.max(0, at - 26));
      const b = this.flightPose(i, at + 26);
      const turn = a.tx * b.ty - a.ty * b.tx;
      this.place(i, p, Math.max(-0.75, Math.min(0.75, turn * 3.2)) + Math.sin(time * 2.1 + i * 1.7) * 0.07, time);
      const g = this.frame.gliders[i]!;
      g.lit = run.light[i]!;
      const spread = 0.7 * smooth(f.homeTick[0]! - 330, f.homeTick[0]!, n);
      if (spread > 0) {
        g.x -= FORM_BACK[i]! * spread;
        g.y += FORM_SIDE[i]! * spread;
        if (n > f.homeTick[0]! - 200) g.top = true;
      }
      if (join && join.amount < 1) {
        const q = this.joining(i, join.titleTime, join.amount, at);
        g.x = q.x;
        g.y = q.y;
        g.tx = q.tx;
        g.ty = q.ty;
      }
      let trail = trails;
      if (st === GROUNDED) trail = this.falling(i, p, (n - stop) * DT);
      else if (st === HOME) {
        /* Settle on the big cloud and stay there. */
        const t = (n - stop) * DT;
        const out = 1 - Math.exp(-t * 2.6);
        g.y += 2.5 * Math.sin(time * 1.3 + i) * out;
        g.scale *= 1 - 0.05 * out;
        g.top = true;
        trail = 1 - smooth(0, 0.6, t);
        if (t < 1.1) {
          light.put(GLOW, g.x, g.y, 60 + 120 * t, LAMP_GLOW, 1.1 * Math.exp(-t * 4), 0, 0, 0);
          over.put(RING, g.x, g.y, 24 + 90 * out, PAPER, 0.8 * (1 - t / 1.1), 0.06, 0, 0.3);
        }
      }
      if (n > stop + 300 && st === GROUNDED) continue;
      under.put(SHADE, g.x + 8, g.y + 30, 44, SHADOW, 0.36 * g.alpha, 0, 0, 1);
      if (trail * g.alpha > 0.02 && (!join || join.amount >= 1)) {
        let prev = this.flightPose(i, at - 8);
        for (let s = 1; s <= 22; s++) {
          const next = this.flightPose(i, at - 8 - s * 7);
          this.ribbon(prev, next, (s - 1) / 22, s / 22, trail * g.alpha);
          prev = next;
        }
      }
      if (st === 0 && g.lit > 0.02) {
        light.put(GLOW, g.x, g.y, 74, AMBER, 0.5 * g.lit, 0, 0, 0);
        over.put(RING, g.x, g.y, 37, INK, 0.5 * smooth(0, 0.15, g.lit), 0.2, 0, 1);
        over.put(ARC, g.x, g.y, 37, g.lit > 0.6 ? AMBER_HOT : AMBER, 1, 0.2, g.lit, 1);
      }
    }
  }

  /** On the way from the title picture into the first sky. The V turns as one. */
  private joining(i: number, titleTime: number, k: number, n: number): Pose {
    const lead = (u: number): [number, number] => {
      const a = this.titlePose(0, titleTime);
      const b = this.flightPose(0, n);
      const bend = Math.sin(u * Math.PI);
      return [a.x + (b.x - a.x) * u + a.tx * 190 * bend, a.y + (b.y - a.y) * u + a.ty * 190 * bend];
    };
    const [x0, y0] = lead(Math.max(0, k - 0.02));
    const [x1, y1] = lead(Math.min(1, k + 0.02));
    const from = this.titlePose(0, titleTime);
    let tx = x1 - x0;
    let ty = y1 - y0;
    const d = Math.hypot(tx, ty) || 1;
    const w = smooth(0, 0.25, k);
    tx = from.tx * (1 - w) + (tx / d) * w;
    ty = from.ty * (1 - w) + (ty / d) * w;
    const e = smooth(0.7, 1, k);
    tx = tx * (1 - e) + e;
    ty = ty * (1 - e);
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    const [x, y] = lead(k);
    const back = FORM_BACK[i]! * (1.15 - 0.15 * k);
    const side = FORM_SIDE[i]!;
    return { x: x - tx * back - ty * side, y: y - ty * back + tx * side, tx, ty };
  }

  /** A grounded glider tumbles out of the sky. Returns how much of its trail is left. */
  private falling(i: number, p: Pose, t: number): number {
    const { light, over } = this.r;
    const g = this.frame.gliders[i]!;
    const fall = Math.min(1, t / 1.7);
    const spin = (fall * fall * 7 + fall * 2) * (i % 2 ? 1 : -1);
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    g.tx = p.tx * cs - p.ty * sn;
    g.ty = p.tx * sn + p.ty * cs;
    const drift = 60 * (1 - Math.exp(-t * 2.2));
    const [dx, dy] = this.view.turned ? [-120, 0] : [0, 120];
    g.x += p.tx * drift + Math.sin(t * 7) * 9 * fall + dx * fall * fall;
    g.y += p.ty * drift + dy * fall * fall;
    g.scale = GLIDER_SIZE * (1 - 0.62 * fall);
    g.roll += Math.sin(t * 9) * 0.9;
    g.alpha = 1 - smooth(0.55, 1, fall);
    g.lit = 1 - smooth(0, 0.5, fall);
    if (t < 0.7) {
      light.put(GLOW, p.x, p.y, 60 + 260 * t, AMBER_HOT, 1.5 * Math.exp(-t * 6), 0, 0, 0);
      over.put(RING, p.x, p.y, 30 + 190 * (1 - Math.exp(-t * 5)), AMBER, 0.9 * (1 - t / 0.7), 0.05, 0, 0.2);
    }
    return 1 - smooth(0, 0.5, fall);
  }

  /** Dots along the route, from the leader onwards. */
  route(n: number, time: number, strength: number): void {
    const f = this.field!;
    const gap = 26;
    const start = Math.max(0, n);
    const x0 = this.view.camX - this.view.spanX / 2 - 40;
    const x1 = this.view.camX + this.view.spanX / 2 + 40;
    const stop = f.homeTick[0]! - 150;
    for (let tick = Math.ceil((start + 34) / gap) * gap; tick < stop; tick += gap) {
      const x = f.gx[tick]!;
      if (x < x0) continue;
      if (x > x1) break;
      const ahead = (tick - start) / 120;
      const a = strength * smooth(0.15, 0.9, ahead) * (0.95 - 0.35 * smooth(2, 9, ahead));
      const pulse = 0.5 + 0.5 * Math.sin(tick * 0.016 - time * 3.2);
      const y = f.gy[tick]!;
      const r = 3.1 + pulse * pulse;
      this.r.under.put(DISC, x, y, r + 2.4, INK, 0.5 * a, 0, 0, 1);
      this.r.under.put(DISC, x, y, r, DOT, Math.min(1, a * (0.95 + 0.3 * pulse)), 0, 0, 1);
    }
  }

  clouds(run: Run, n: number): void {
    const out = this.frame.clouds;
    for (const c of run.clouds) {
      const age = (n - c.born) * DT;
      const size = cloudSize(Math.max(0.004, age), c.life);
      if (size <= 0) continue;
      const fade = Math.max(0, Math.min(1, (age - (c.life - CLOUD_FADE)) / CLOUD_FADE));
      const open = Math.min(1, age / CLOUD_GROW);
      if (age < 0.5) {
        const k = age / 0.5;
        this.r.over.put(RING, c.x, c.y, c.radius * (0.35 + 1.05 * (1 - (1 - k) * (1 - k))), PAPER, 0.55 * (1 - k) * (1 - k), 0.05, 0, 0.4);
      }
      let lining = 0;
      if (c.stopped >= 2) {
        const since = (n - (this.liningAt.get(c.nth) ?? n)) * DT;
        lining = 0.07 + 1.1 * Math.exp(-since * 2.6);
      }
      out.push({
        x: c.x,
        y: c.y,
        radius: c.radius * 1.08,
        size: 0.35 + 0.65 * open * (2 - open),
        block: c.radius * CLOUD_BLOCK * size,
        age,
        thin: fade,
        seed: (c.nth * 0.373 + c.x * 0.0007) % 1,
        lining: lining * (1 - fade),
      });
    }
  }

  /** The cloud they fly home to, with an outline for everybody who is missing. */
  home(run: Run | null, time: number, n: number): void {
    if (Math.abs(this.view.camX - HOME_X) > BOARD_W) return;
    const out = this.frame.clouds as CloudView[];
    out.push({ x: HOME_AT.x, y: HOME_AT.y, radius: HOME_AT.r, size: 1, block: 0, age: 60, thin: 0, seed: 0.62, lining: 0, tone: HOME_TONE, detail: 2 });
    if (!run) return;
    for (let i = 0; i < SQUAD; i++) {
      if (run.status[i] !== GROUNDED) continue;
      const at = i * this.field!.ticks + this.field!.homeTick[i]!;
      const x = this.field!.gx[at]! - FORM_BACK[i]! * 0.7;
      const y = this.field!.gy[at]! + FORM_SIDE[i]! * 0.7;
      const a = 0.55 * smooth(0, 120, n - this.field!.homeTick[0]!);
      this.r.over.put(DASH, x, y, 25, INK, a, 0.09, 9, (time * 0.1) % 1);
    }
  }

  letters(dissolve: number, alpha: number): void {
    const k = this.view.turned ? 0.71 : 1;
    this.frame.letters = { x: TITLE_X, y: this.view.turned ? BOARD_H / 2 : 372, halfW: 600 * k, halfH: 300 * k, dissolve, alpha };
  }

  cursor(c: Cursor, time: number): void {
    const { over } = this.r;
    const col = c.ninth ? LAMP_GLOW : PAPER;
    over.put(RING, c.x, c.y, c.radius + 1.5, INK, 0.28 * c.strength, 0.035, 0, 1);
    over.put(DASH, c.x, c.y, c.radius, col, 0.85 * c.strength * (1 - 0.45 * c.heat), 0.024, 30 - 18 * c.heat, (time * 0.35) % 1);
    over.put(DISC, c.x, c.y, 5, INK, 0.4 * c.strength, 0, 0, 1);
    over.put(DISC, c.x, c.y, 3.4, col, c.strength, 0, 0, 1);
    /* One lamp-coloured pip per light, above the ring where a finger does not hide it. */
    const up = this.view.turned ? [1, 0] : [0, -1];
    const along = this.view.turned ? [0, 1] : [1, 0];
    for (let i = 0; i < c.cuts; i++) {
      const o = (i - (c.cuts - 1) / 2) * 24;
      const x = c.x + up[0]! * (c.radius + 20) + along[0]! * o;
      const y = c.y + up[1]! * (c.radius + 20) + along[1]! * o;
      over.put(DISC, x, y, 9.5, INK, 0.55 * c.strength, 0, 0, 1);
      over.put(DISC, x, y, 7, AMBER_HOT, c.strength, 0, 0, 1);
      over.put(GLOW, x, y, 22, AMBER, 0.55 * c.strength, 0, 0, 0);
    }
  }

  /** How many burning lights pass through a circle right now. */
  lightsThrough(x: number, y: number, radius: number): number {
    let k = 0;
    const f = this.field!;
    for (let j = 0; j < f.lampCount; j++) {
      const l = this.frame.lamps[j];
      if (!l || l.on < 0.4) continue;
      const dx = x - l.x;
      const dy = y - l.y;
      const c = Math.cos(l.angle);
      const s = Math.sin(l.angle);
      const along = Math.max(0, Math.min(l.range * 0.9, dx * c + dy * s));
      const ox = dx - along * c;
      const oy = dy - along * s;
      if (ox * ox + oy * oy < radius * radius) k++;
    }
    return k;
  }

  /** A ring that closes in on a spot and presses: the hand of the demo pilot, or a hint. */
  press(x: number, y: number, radius: number, t: number, time: number): void {
    const { over } = this.r;
    const k = smooth(0, 1, t);
    const a = Math.min(1, t * 4);
    over.put(RING, x, y, radius * (1.5 - 0.5 * k), INK, 0.3 * a, 0.04, 0, 1);
    over.put(DASH, x, y, radius * (1.5 - 0.5 * k), PAPER, 0.95 * a, 0.028, 30, (time * 0.35) % 1);
    over.put(DISC, x, y, 17 - 6 * k, PAPER, 0.9 * a, 0, 0, 1);
    over.put(RING, x, y, 26 - 8 * k, PAPER, 0.8 * a, 0.12, 0, 1);
  }
}

const HOME_TONE: RGB = [0.82, 0.78, 0.8];
