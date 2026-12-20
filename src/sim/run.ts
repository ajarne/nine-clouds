import { lifeAt, sightDist2, type Field } from './field.ts';
import {
  CALM_TIME,
  CLOSE_CALL,
  CLOSE_WINDOW,
  CLOUDS,
  CLOUD_BLOCK,
  DT,
  PTS_CLOSE,
  PTS_FULL,
  PTS_KEPT,
  PTS_LAND,
  PTS_LINING,
  PTS_LINING_3,
  PTS_SHADE_PER_TICK,
  PTS_SKY,
  RELIGHT_TIME,
  SPOT_TIME,
  SQUAD,
  STOP_TICKS,
  cloudRadius,
  cloudSize,
} from './rules.ts';

export interface Tap {
  tick: number;
  x: number;
  y: number;
}

export interface Cloud {
  nth: number;
  x: number;
  y: number;
  born: number;
  radius: number;
  life: number;
  /** Glider-ticks of light swallowed, per lamp. */
  swallowed: Uint16Array;
  stopped: number;
  close: boolean;
}

export const FLYING = 0;
export const GROUNDED = 1;
export const HOME = 2;

export type RunEvent =
  | { type: 'cloud'; tick: number; cloud: number }
  | { type: 'stop'; tick: number; cloud: number; lamp: number; count: number }
  | { type: 'close'; tick: number; cloud: number; glider: number }
  | { type: 'spotted'; tick: number; glider: number; lamp: number }
  | { type: 'grounded'; tick: number; glider: number; lamp: number }
  | { type: 'board'; tick: number; board: number; flying: number }
  | { type: 'home'; tick: number; glider: number; nth: number }
  | { type: 'end'; tick: number };

export interface Score {
  home: number;
  full: boolean;
  /** Skies cleared, summed over the gliders (the last sky counts as landing). */
  skies: number;
  linings: number;
  triples: number;
  closeCalls: number;
  used: number;
  kept: number;
  stops: number;
  homePts: number;
  lostPts: number;
  fullPts: number;
  liningPts: number;
  closePts: number;
  keptPts: number;
  shadePts: number;
  total: number;
}

/** One flight. Pure state plus step(); no clock, no randomness, no DOM. */
export class Run {
  readonly field: Field;
  tick: number;
  ended = false;
  readonly status = new Uint8Array(SQUAD);
  readonly light = new Float64Array(SQUAD);
  /** Lamp that is lighting glider i right now, or -1. */
  readonly litBy = new Int16Array(SQUAD).fill(-1);
  readonly groundedAt = new Int32Array(SQUAD).fill(-1);
  readonly groundedBy = new Int16Array(SQUAD).fill(-1);
  readonly homeAt = new Int32Array(SQUAD).fill(-1);
  readonly darkUntil: Int32Array;
  readonly clouds: Cloud[] = [];
  readonly taps: Tap[] = [];
  events: RunEvent[] = [];
  skies = 0;
  /** Glider-ticks of light that a cloud kept away. */
  shade = 0;
  private flying = SQUAD;
  private homeCount = 0;
  private pending: Array<{ x: number; y: number }> = [];

  constructor(field: Field) {
    this.field = field;
    this.tick = field.start;
    this.darkUntil = new Int32Array(field.lampCount);
  }

  get cloudsLeft(): number {
    return CLOUDS - this.clouds.length - this.pending.length;
  }

  /** Ask for a cloud. It exists from the next tick on. */
  tap(x: number, y: number): boolean {
    if (this.ended || this.cloudsLeft <= 0 || this.tick + 1 < this.field.open) return false;
    this.pending.push({ x: Math.round(x), y: Math.round(y) });
    return true;
  }

  step(): void {
    if (this.ended) return;
    const f = this.field;
    const n = ++this.tick;
    this.events.length = 0;

    if (this.pending.length) {
      for (const p of this.pending) {
        const nth = this.clouds.length;
        this.taps.push({ tick: n, x: p.x, y: p.y });
        this.clouds.push({
          nth,
          x: p.x,
          y: p.y,
          born: n,
          radius: cloudRadius(nth),
          life: lifeAt(f, p.x, p.y, nth),
          swallowed: new Uint16Array(f.lampCount),
          stopped: 0,
          close: false,
        });
        this.events.push({ type: 'cloud', tick: n, cloud: nth });
      }
      this.pending.length = 0;
    }

    const ticks = f.ticks;
    const status = this.status;
    const litNow = this.litNow;
    litNow.fill(-1);
    const saver = this.saver;
    saver.fill(-1);

    const end = f.pairStart[n + 1 <= ticks ? n + 1 : ticks]!;
    for (let p = f.pairStart[Math.min(n, ticks)]!; p < end; p++) {
      const i = f.pairGlider[p]!;
      if (status[i] !== FLYING) continue;
      const j = f.pairLamp[p]!;
      if (n < this.darkUntil[j]!) continue;
      const at = i * ticks + n;
      const px = f.gx[at]!;
      const py = f.gy[at]!;
      let blocked = false;
      for (let c = this.clouds.length - 1; c >= 0; c--) {
        const cl = this.clouds[c]!;
        const size = cloudSize((n - cl.born) * DT, cl.life);
        if (size <= 0) continue;
        const rb = cl.radius * CLOUD_BLOCK * size;
        if (sightDist2(f.lampX[j]!, f.lampY[j]!, px, py, cl.x, cl.y) >= rb * rb) continue;
        blocked = true;
        saver[i] = c;
      }
      if (blocked) {
        /* Where clouds overlap only the oldest gets the credit: piling them up earns nothing. */
        const cl = this.clouds[saver[i]!]!;
        const sw = ++cl.swallowed[j]!;
        if (sw === STOP_TICKS) {
          cl.stopped++;
          this.events.push({ type: 'stop', tick: n, cloud: cl.nth, lamp: j, count: cl.stopped });
        }
      }
      if (blocked) this.shade++;
      else if (litNow[i]! < 0) litNow[i] = j;
    }

    for (let i = 0; i < SQUAD; i++) {
      if (status[i] !== FLYING) continue;
      const j = litNow[i]!;
      if (j >= 0) {
        if (this.litBy[i]! < 0) this.events.push({ type: 'spotted', tick: n, glider: i, lamp: j });
        const e = this.light[i]! + DT / SPOT_TIME;
        this.light[i] = e;
        if (e >= 1) {
          status[i] = GROUNDED;
          this.flying--;
          this.groundedAt[i] = n;
          this.groundedBy[i] = j;
          this.darkUntil[j] = n + Math.round(RELIGHT_TIME / DT);
          this.events.push({ type: 'grounded', tick: n, glider: i, lamp: j });
          for (let q = 0; q < SQUAD; q++) if (litNow[q] === j) litNow[q] = -1;
        }
      } else {
        const c = saver[i]!;
        if (c >= 0 && this.litBy[i]! >= 0 && this.light[i]! >= CLOSE_CALL) {
          const cl = this.clouds[c]!;
          if (!cl.close && (n - cl.born) * DT <= CLOSE_WINDOW) {
            cl.close = true;
            this.events.push({ type: 'close', tick: n, cloud: c, glider: i });
          }
        }
        const e = this.light[i]! - DT / CALM_TIME;
        this.light[i] = e > 0 ? e : 0;
      }
      this.litBy[i] = litNow[i]!;
    }

    for (let k = 0; k < f.boards.length; k++) {
      const exits = f.exitTick[k]!;
      for (let i = 0; i < SQUAD; i++) {
        if (exits[i] === n && status[i] === FLYING) {
          if (k < f.boards.length - 1) this.skies++;
          if (i === this.lastFlying()) {
            this.events.push({ type: 'board', tick: n, board: k, flying: this.flying });
          }
        }
      }
    }
    for (let i = 0; i < SQUAD; i++) {
      if (status[i] === FLYING && n >= f.homeTick[i]!) {
        status[i] = HOME;
        this.flying--;
        this.homeAt[i] = n;
        this.homeCount++;
        this.events.push({ type: 'home', tick: n, glider: i, nth: this.homeCount });
      }
    }
    if (this.flying === 0 || n >= ticks - 1) {
      this.ended = true;
      this.events.push({ type: 'end', tick: n });
    }
  }

  private readonly litNow = new Int16Array(SQUAD);
  private readonly saver = new Int16Array(SQUAD);

  private lastFlying(): number {
    for (let i = SQUAD - 1; i >= 0; i--) if (this.status[i] === FLYING) return i;
    return -1;
  }

  get flyingCount(): number {
    return this.flying;
  }

  score(): Score {
    let linings = 0;
    let triples = 0;
    let closeCalls = 0;
    let stops = 0;
    for (const c of this.clouds) {
      stops += c.stopped;
      if (c.stopped >= 3) triples++;
      else if (c.stopped === 2) linings++;
      if (c.close) closeCalls++;
    }
    const home = this.homeCount;
    const used = this.clouds.length;
    const full = home === SQUAD;
    /* Clouds left over only pay out when nobody was sacrificed for them. */
    const kept = full ? CLOUDS - used : 0;
    const homePts = home * (2 * PTS_SKY + PTS_LAND);
    const lostPts = (this.skies - this.skiesOfHome()) * PTS_SKY;
    const fullPts = full ? PTS_FULL : 0;
    const liningPts = linings * PTS_LINING + triples * PTS_LINING_3;
    const closePts = closeCalls * PTS_CLOSE;
    const keptPts = kept * PTS_KEPT;
    const shadePts = Math.floor(this.shade * PTS_SHADE_PER_TICK);
    return {
      home,
      full,
      skies: this.skies,
      linings,
      triples,
      closeCalls,
      used,
      kept,
      stops,
      homePts,
      lostPts,
      fullPts,
      liningPts,
      closePts,
      keptPts,
      shadePts,
      total: homePts + lostPts + fullPts + liningPts + closePts + keptPts + shadePts,
    };
  }

  /** Gliders that landed have cleared every sky before the last one. */
  private skiesOfHome(): number {
    return this.homeCount * (this.field.boards.length - 1);
  }

  clone(): Run {
    const r = new Run(this.field);
    r.tick = this.tick;
    r.ended = this.ended;
    r.status.set(this.status);
    r.light.set(this.light);
    r.litBy.set(this.litBy);
    r.groundedAt.set(this.groundedAt);
    r.groundedBy.set(this.groundedBy);
    r.homeAt.set(this.homeAt);
    r.darkUntil.set(this.darkUntil);
    for (const c of this.clouds) r.clouds.push({ ...c, swallowed: c.swallowed.slice() });
    r.taps.push(...this.taps);
    r.skies = this.skies;
    r.shade = this.shade;
    r.flying = this.flying;
    r.homeCount = this.homeCount;
    r.pending = [...this.pending];
    return r;
  }

  /** Fingerprint of the complete state, for determinism checks across engines. */
  hash(): number {
    const buf = new Float64Array(SQUAD * 3 + 2);
    for (let i = 0; i < SQUAD; i++) {
      const at = i * this.field.ticks + Math.min(this.tick, this.field.ticks - 1);
      buf[i * 3] = this.field.gx[at]!;
      buf[i * 3 + 1] = this.field.gy[at]!;
      buf[i * 3 + 2] = this.light[i]! + this.status[i]! * 10;
    }
    buf[SQUAD * 3] = this.tick;
    buf[SQUAD * 3 + 1] = this.score().total;
    const bytes = new Uint8Array(buf.buffer);
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i]!;
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }
}

/** Plays a list of taps to the end. */
export function replay(field: Field, taps: readonly Tap[]): Run {
  const run = new Run(field);
  let k = 0;
  while (!run.ended) {
    while (k < taps.length && taps[k]!.tick <= run.tick + 1) {
      run.tap(taps[k]!.x, taps[k]!.y);
      k++;
    }
    run.step();
  }
  return run;
}
