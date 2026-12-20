import { dcos, dsin } from './math.ts';
import { pathAt, type Path, type PathPoint } from './path.ts';
import {
  BOARD_W,
  DT,
  FORM_BACK,
  FORM_SIDE,
  HOME_GAP,
  HOME_RUN,
  HOME_TIME,
  LEAD_IN,
  OPENING,
  SETTLE_TIME,
  SPEED,
  SQUAD,
  cloudLife,
  heatFactor,
} from './rules.ts';

/** A lighthouse lamp. Coordinates are local to its board. */
export interface Lamp {
  x: number;
  y: number;
  /** Centre of the beam, and how far and how fast it swings around it. amp = 0 holds still. */
  base: number;
  amp: number;
  omega: number;
  phase: number;
  half: number;
  range: number;
}

export interface Board {
  level: number;
  seed: number;
  path: Path;
  lamps: Lamp[];
}

/** Distance into the last leg after t seconds: starts at full speed, ends at rest. */
function glide(t: number, v0: number): number {
  const u = t >= HOME_TIME ? 1 : t / HOME_TIME;
  return (u * u * u - 2 * u * u + u) * v0 * HOME_TIME + (3 * u * u - 2 * u * u * u) * HOME_RUN;
}

/** Lamps light up this many seconds before the squad enters their board. */
const LAMP_LEAD = 0.6;

/**
 * Boards compiled for play. Glider positions depend only on the tick, never on the player, so every
 * "this lamp would see that glider" pair can be worked out once. A run then only has to ask whether
 * a cloud is in the way, which makes a full run cost well under a millisecond.
 */
export interface Field {
  boards: Board[];
  ticks: number;
  /** Tick at which a flight begins, first tick at which a cloud can open, and tick of the first light. */
  start: number;
  open: number;
  first: number;
  /** Tick at which the leader enters board k; the last entry is the start of the home run. */
  enter: number[];
  /** Positions and headings, [glider * ticks + tick]. */
  gx: Float64Array;
  gy: Float64Array;
  gtx: Float64Array;
  gty: Float64Array;
  /** Tick at which glider i has left board k: exitTick[k][i]. */
  exitTick: number[][];
  homeTick: number[];
  lampCount: number;
  lampX: Float64Array;
  lampY: Float64Array;
  lampBoard: Uint8Array;
  lampOn: Int32Array;
  lampOff: Int32Array;
  pairStart: Int32Array;
  pairLamp: Uint8Array;
  pairGlider: Uint8Array;
}

export function boardTicks(b: Board): number {
  return Math.ceil(b.path.len / (SPEED[b.level]! * DT));
}

export function lampAngle(l: Lamp, seconds: number): number {
  return l.amp === 0 ? l.base : l.base + l.amp * dsin(l.omega * seconds + l.phase);
}

export function compileField(boards: Board[], withHome: boolean, opening = OPENING): Field {
  const first = boards[0]!;
  const enter: number[] = [Math.ceil(LEAD_IN / (SPEED[first.level]! * DT))];
  for (const b of boards) enter.push(enter[enter.length - 1]! + boardTicks(b));
  const last = boards[boards.length - 1]!;
  const vLast = SPEED[last.level]!;
  const homeStart = enter[boards.length]!;
  const tailDist = FORM_BACK[SQUAD - 1]!;
  const ticks = withHome
    ? homeStart + Math.ceil((HOME_TIME + HOME_GAP * SQUAD) / DT) + 2
    : homeStart + Math.ceil((tailDist + 60) / (vLast * DT));

  const gx = new Float64Array(SQUAD * ticks);
  const gy = new Float64Array(SQUAD * ticks);
  const gtx = new Float64Array(SQUAD * ticks);
  const gty = new Float64Array(SQUAD * ticks);
  const exitTick: number[][] = boards.map(() => new Array<number>(SQUAD).fill(ticks));
  const homeTick = FORM_BACK.map((_, i) => (withHome ? homeStart + Math.ceil((HOME_TIME - 0.3 + HOME_GAP * i) / DT) : ticks - 1));
  const pt: PathPoint = { x: 0, y: 0, tx: 1, ty: 0 };

  for (let n = 0; n < ticks; n++) {
    let k = 0;
    while (k < boards.length && n >= enter[k + 1]!) k++;
    const t = (n - enter[k]!) * DT;
    const landing = withHome && k === boards.length;
    const lead = landing ? glide(t, vLast) : (k < boards.length ? SPEED[boards[k]!.level]! : vLast) * t;
    for (let i = 0; i < SQUAD; i++) {
      let s = lead - FORM_BACK[i]!;
      let b = k;
      if (s < 0 && b > 0) {
        b--;
        s += boards[b]!.path.len;
      }
      const side = FORM_SIDE[i]!;
      const at = i * ticks + n;
      if (b < boards.length) {
        pathAt(boards[b]!.path, s, side, pt);
        gx[at] = pt.x + b * BOARD_W;
        gy[at] = pt.y;
        gtx[at] = pt.tx;
        gty[at] = pt.ty;
      } else {
        const p = last.path;
        gx[at] = b * BOARD_W + s;
        gy[at] = p.y[p.n - 1]! + side;
        gtx[at] = 1;
        gty[at] = 0;
      }
      for (let q = 0; q < boards.length; q++) {
        if (exitTick[q]![i] === ticks && gx[at]! >= (q + 1) * BOARD_W) exitTick[q]![i] = n;
      }
    }
  }

  const lamps: Array<{ lamp: Lamp; board: number }> = [];
  boards.forEach((b, board) => b.lamps.forEach((lamp) => lamps.push({ lamp, board })));
  const m = lamps.length;
  const lampX = new Float64Array(m);
  const lampY = new Float64Array(m);
  const lampBoard = new Uint8Array(m);
  const lampOn = new Int32Array(m);
  const lampOff = new Int32Array(m);
  const tanHalf = new Float64Array(m);
  lamps.forEach(({ lamp, board }, j) => {
    lampX[j] = lamp.x + board * BOARD_W;
    lampY[j] = lamp.y;
    lampBoard[j] = board;
    const v = SPEED[boards[board]!.level]!;
    lampOn[j] = Math.max(0, enter[board]! - Math.ceil(LAMP_LEAD / DT));
    lampOff[j] = enter[board + 1]! + Math.ceil((tailDist + 20) / (v * DT));
    tanHalf[j] = dsin(lamp.half) / dcos(lamp.half);
  });

  const pairStart = new Int32Array(ticks + 1);
  const pl: number[] = [];
  const pg: number[] = [];
  for (let n = 0; n < ticks; n++) {
    pairStart[n] = pl.length;
    for (let j = 0; j < m; j++) {
      if (n < lampOn[j]! || n >= lampOff[j]!) continue;
      const { lamp, board } = lamps[j]!;
      const a = lampAngle(lamp, (n - enter[board]!) * DT);
      const c = dcos(a);
      const s = dsin(a);
      for (let i = 0; i < SQUAD; i++) {
        const dx = gx[i * ticks + n]! - lampX[j]!;
        const dy = gy[i * ticks + n]! - lampY[j]!;
        const along = dx * c + dy * s;
        if (along <= 0 || dx * dx + dy * dy > lamp.range * lamp.range) continue;
        const off = dx * s - dy * c;
        if ((off < 0 ? -off : off) > along * tanHalf[j]!) continue;
        pl.push(j);
        pg.push(i);
      }
    }
  }
  pairStart[ticks] = pl.length;

  let dawn = 0;
  while (dawn < ticks - 1 && pairStart[dawn + 1] === 0) dawn++;
  /* Boards that are judged alone run from the beginning. */
  const start = withHome ? Math.max(0, dawn - Math.round(opening / DT)) : 0;

  return {
    boards,
    ticks,
    start,
    open: withHome ? start + Math.round(SETTLE_TIME / DT) : 0,
    first: dawn,
    enter,
    gx,
    gy,
    gtx,
    gty,
    exitTick,
    homeTick,
    lampCount: m,
    lampX,
    lampY,
    lampBoard,
    lampOn,
    lampOff,
    pairStart,
    pairLamp: Uint8Array.from(pl),
    pairGlider: Uint8Array.from(pg),
  };
}

/** Squared distance from a cloud's centre to the line of sight between lamp and glider. */
export function sightDist2(
  lx: number,
  ly: number,
  px: number,
  py: number,
  cx: number,
  cy: number,
): number {
  const dx = px - lx;
  const dy = py - ly;
  const d2 = dx * dx + dy * dy;
  let t = d2 > 0 ? ((cx - lx) * dx + (cy - ly) * dy) / d2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const ex = lx + dx * t - cx;
  const ey = ly + dy * t - cy;
  return ex * ex + ey * ey;
}

export function nearestLamp(f: Field, x: number, y: number): number {
  let best = 1e18;
  for (let j = 0; j < f.lampCount; j++) {
    const dx = f.lampX[j]! - x;
    const dy = f.lampY[j]! - y;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** How long a cloud would last here, in seconds. */
export function lifeAt(f: Field, x: number, y: number, nth: number): number {
  return cloudLife(nth) * heatFactor(nearestLamp(f, x, y));
}
