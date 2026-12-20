import { lampAngle, type Field } from './field.ts';
import { Rng, dcos, dsin } from './math.ts';
import { BoardPlanner, type Plan } from './planner.ts';
import { BOARD_W, CLOUDS, DT, PTS_KEPT, PTS_LINING, PTS_LINING_3, SQUAD } from './rules.ts';
import { Run, replay, type Tap } from './run.ts';

/**
 * The players we test skies with. All of them go through the same Run as a human does: they may
 * only call tap(), and only at the current tick.
 */

export type BotName =
  | 'idle'
  | 'random'
  | 'onsquad'
  | 'onlamps'
  | 'reflex'
  | 'novice'
  | 'onpath'
  | 'reader'
  | 'planner';

export interface Bot {
  name: string;
  play(field: Field, seed: number): Run;
}

interface Loss {
  tick: number;
  glider: number;
  lamp: number;
}

/** First glider that will be grounded within `horizon` seconds if nothing more is done. */
export function nextLoss(run: Run, horizon: number): Loss | null {
  const probe = run.clone();
  const until = run.tick + Math.round(horizon / DT);
  while (!probe.ended && probe.tick < until) {
    probe.step();
    for (const e of probe.events) {
      if (e.type === 'grounded') return { tick: e.tick, glider: e.glider, lamp: e.lamp };
    }
  }
  return null;
}

/** Middle of the stretch of path that `lamp` lights while the squad passes around `tick`. */
export function passCentre(field: Field, lamp: number, tick: number): { x: number; y: number; from: number } {
  let sx = 0;
  let sy = 0;
  let k = 0;
  let from = tick;
  const a = Math.max(0, tick - 120);
  const b = Math.min(field.ticks, tick + 150);
  for (let n = a; n < b; n++) {
    for (let p = field.pairStart[n]!; p < field.pairStart[n + 1]!; p++) {
      if (field.pairLamp[p] !== lamp) continue;
      const at = field.pairGlider[p]! * field.ticks + n;
      sx += field.gx[at]!;
      sy += field.gy[at]!;
      k++;
      if (n < from) from = n;
    }
  }
  return k ? { x: sx / k, y: sy / k, from } : { x: 0, y: 0, from };
}

function lampDir(field: Field, j: number, tick: number): { c: number; s: number } {
  const board = field.lampBoard[j]!;
  let first = 0;
  for (let k = 0; k < board; k++) first += field.boards[k]!.lamps.length;
  const lamp = field.boards[board]!.lamps[j - first]!;
  const a = lampAngle(lamp, (tick - field.enter[board]!) * DT);
  return { c: dcos(a), s: dsin(a) };
}

const idle: Bot = { name: 'idle', play: (field) => replay(field, []) };

/** Nine clouds anywhere, any time. */
const random: Bot = {
  name: 'random',
  play(field, seed) {
    const rng = new Rng(seed);
    const taps: Tap[] = [];
    const end = field.enter[field.boards.length]!;
    for (let i = 0; i < CLOUDS; i++) {
      const tick = rng.int(field.open, end);
      let k = 0;
      while (k < field.boards.length - 1 && tick >= field.enter[k + 1]!) k++;
      taps.push({ tick, x: k * BOARD_W + rng.range(60, 1540), y: rng.range(80, 820) });
    }
    taps.sort((a, b) => a.tick - b.tick);
    return replay(field, taps);
  },
};

/** Drops a cloud on the squad at a steady beat. */
const onsquad: Bot = {
  name: 'onsquad',
  play(field, seed) {
    const rng = new Rng(seed);
    const run = new Run(field);
    const gap = (field.enter[field.boards.length]! - field.start) / (CLOUDS + 0.5);
    let next = field.start + gap * rng.range(0.3, 1);
    while (!run.ended) {
      if (run.tick >= next) {
        const n = Math.min(field.ticks - 1, run.tick + 40);
        run.tap(field.gx[n]!, field.gy[n]!);
        next += gap;
      }
      run.step();
    }
    return run;
  },
};

/** Smothers lighthouses one after the other as the squad gets near them. */
const onlamps: Bot = {
  name: 'onlamps',
  play(field, seed) {
    const rng = new Rng(seed);
    const run = new Run(field);
    const done = new Set<number>();
    while (!run.ended) {
      if (run.tick % 12 === 0 && run.cloudsLeft > 0) {
        const loss = nextLoss(run, 1.3);
        if (loss && !done.has(loss.lamp)) {
          done.add(loss.lamp);
          run.tap(field.lampX[loss.lamp]! + rng.gauss() * 12, field.lampY[loss.lamp]! + rng.gauss() * 12);
        }
      }
      run.step();
    }
    return run;
  },
};

/**
 * Pure reaction, better than any human: 0.2 s after a glider is lit, a cloud opens exactly on it.
 * If this one did well, the game would be about reflexes.
 */
const reflex: Bot = {
  name: 'reflex',
  play(field) {
    const run = new Run(field);
    const wait = Math.round(0.2 / DT);
    let due = -1;
    let who = 0;
    while (!run.ended) {
      if (due < 0) {
        for (let i = 0; i < SQUAD; i++) {
          if (run.status[i] === 0 && run.litBy[i]! >= 0) {
            due = run.tick + wait;
            who = i;
            break;
          }
        }
      }
      if (due >= 0 && run.tick >= due) {
        if (run.status[who] === 0 && run.litBy[who]! >= 0) run.tap(field.gx[who * field.ticks + run.tick]!, field.gy[who * field.ticks + run.tick]!);
        due = -1;
      }
      run.step();
    }
    return run;
  },
};

interface Hands {
  /** How far ahead this player thinks, in seconds. */
  horizon: number;
  /** Lead before the light is reached at which they tap. */
  lead: number;
  aim: number;
  timing: number;
  /** Chance to overlook a light until it is already on a glider, and how long after that they tap. */
  blind: number;
  late: readonly [number, number];
  /** Chance to spend a cloud on a light that would have missed anyway. */
  waste: number;
  /** True: taps where the light is now, not where it is going to be. */
  naive: boolean;
}

const LATE = [0.38, 0.63] as const;

/** One light at a time, cloud on the path. With perfect hands this is the "greedy" bot. */
function pathPlayer(name: string, h: Hands): Bot {
  return {
    name,
    play(field, seed) {
      const rng = new Rng(seed);
      const run = new Run(field);
      let plan: { tick: number; x: number; y: number } | null = null;
      const handled = new Map<number, number>();
      const overlooked = new Set<number>();
      let nextWaste = field.start + rng.range(1, 7) / DT;
      while (!run.ended) {
        if (!plan && run.tick % 6 === 0 && run.cloudsLeft > 0) {
          const loss = nextLoss(run, h.horizon);
          if (loss) {
            const key = loss.lamp;
            const last = handled.get(key) ?? -1e9;
            if (run.tick - last > 0.9 / DT) {
              const pass = passCentre(field, loss.lamp, loss.tick);
              let { x, y } = pass;
              if (h.naive) {
                /* Where the light crosses the flight path at this moment. */
                const d = lampDir(field, loss.lamp, run.tick);
                let best = 1e9;
                for (let n = run.tick; n < Math.min(field.ticks, run.tick + 3 / DT); n += 6) {
                  const dx = field.gx[n]! - field.lampX[loss.lamp]!;
                  const dy = field.gy[n]! - field.lampY[loss.lamp]!;
                  const along = dx * d.c + dy * d.s;
                  const off = Math.abs(dx * d.s - dy * d.c) + (along < 0 ? 1e6 : 0);
                  if (off < best) {
                    best = off;
                    x = field.gx[n]!;
                    y = field.gy[n]!;
                  }
                }
              }
              if (!overlooked.has(key) && rng.chance(h.blind)) overlooked.add(key);
              const seenAt = overlooked.has(key)
                ? pass.from + rng.range(...h.late) / DT
                : pass.from - h.lead / DT;
              plan = {
                tick: Math.max(run.tick + 1, Math.round(seenAt + (rng.gauss() * h.timing) / DT)),
                x: x + rng.gauss() * h.aim,
                y: y + rng.gauss() * h.aim,
              };
              handled.set(key, plan.tick);
            }
          } else if (h.waste > 0 && run.tick >= nextWaste) {
            nextWaste = run.tick + rng.range(6, 14) / DT;
            if (rng.chance(h.waste)) {
              const n = Math.min(field.ticks - 1, run.tick + 110);
              plan = {
                tick: run.tick + 1,
                x: field.gx[n]! + rng.gauss() * h.aim,
                y: field.gy[n]! + rng.gauss() * h.aim,
              };
            }
          }
        }
        if (plan && run.tick + 1 >= plan.tick) {
          run.tap(plan.x, plan.y);
          plan = null;
        }
        run.step();
      }
      return run;
    },
  };
}

const planners = new WeakMap<Field, BoardPlanner[]>();

export function plannersFor(field: Field): BoardPlanner[] {
  let list = planners.get(field);
  if (!list) {
    list = field.boards.map((_, k) => new BoardPlanner(field, k));
    planners.set(field, list);
  }
  return list;
}

interface Eyes {
  horizon: number;
  /** Acts this long before the loss it wants to prevent; until then it keeps looking. */
  commit: number;
  aim: number;
  timing: number;
}

/**
 * Looks for the one cloud that hides most of the trouble it can foresee, and prefers spots that
 * still work when the hand is a little off. This is our model of somebody who reads sightlines.
 */
function reader(name: string, e: Eyes): Bot {
  return {
    name,
    play(field, seed) {
      const rng = new Rng(seed);
      const run = new Run(field);
      const list = plannersFor(field);
      let plan: { tick: number; x: number; y: number } | null = null;
      while (!run.ended) {
        if (!plan && run.tick % 12 === 0 && run.cloudsLeft > 0) {
          const loss = nextLoss(run, e.commit);
          if (loss) {
            let k = 0;
            while (k < field.boards.length - 1 && loss.tick >= field.enter[k + 1]! + 30) k++;
            const horizon = run.tick + Math.round(e.horizon / DT);
            const picks = list[k]!.advise(run, loss.tick, horizon, 14, run.tick + 24);
            let bestLoss = 1e9;
            for (const pick of picks) {
              let lost = 0;
              for (let t = 0; t < 4; t++) {
                const wob = t === 0 ? 0 : 1;
                lost += foresee(
                  run,
                  Math.max(run.tick + 1, Math.round(pick.tick + (wob * rng.gauss() * e.timing) / DT)),
                  pick.x + wob * rng.gauss() * e.aim,
                  pick.y + wob * rng.gauss() * e.aim,
                  horizon + Math.round(1 / DT),
                );
              }
              if (lost < bestLoss) {
                bestLoss = lost;
                plan = pick;
              }
            }
            if (plan) {
              plan = {
                tick: Math.max(run.tick + 1, Math.round(plan.tick + (rng.gauss() * e.timing) / DT)),
                x: plan.x + rng.gauss() * e.aim,
                y: plan.y + rng.gauss() * e.aim,
              };
            }
          }
        }
        if (plan && run.tick + 1 >= plan.tick) {
          run.tap(plan.x, plan.y);
          plan = null;
        }
        run.step();
      }
      return run;
    },
  };
}

/** Gliders lost up to tick `until` if a cloud is placed at (x, y) on `tick` and nothing else. */
function foresee(run: Run, tick: number, x: number, y: number, until: number): number {
  const probe = run.clone();
  const before = probe.flyingCount;
  let home = 0;
  while (!probe.ended && probe.tick < until) {
    if (probe.tick + 1 === tick) probe.tap(x, y);
    probe.step();
    for (const ev of probe.events) if (ev.type === 'home') home++;
  }
  return before - probe.flyingCount - home;
}

/** Best whole-sky plan: every board solved for each cloud count, then shared out. */
export function planSky(field: Field): { taps: Tap[]; run: Run; used: number } {
  const perBoard = plannersFor(field).map((p) => p.solve(5));
  const value = (p: Plan): number => p.stops.reduce((v, s) => v + (s >= 3 ? PTS_LINING_3 : s === 2 ? PTS_LINING : 0), 0);
  let best: { taps: Tap[]; run: Run; used: number } | null = null;
  const combos: Array<{ plans: Plan[]; used: number; guess: number }> = [];
  const walk = (k: number, acc: Plan[], used: number): void => {
    if (used > CLOUDS) return;
    if (k === perBoard.length) {
      combos.push({
        plans: acc,
        used,
        guess: acc.reduce((v, p) => v + value(p), 0) + (CLOUDS - used) * PTS_KEPT,
      });
      return;
    }
    for (const p of perBoard[k]!) if (p) walk(k + 1, [...acc, p], used + p.clouds);
  };
  walk(0, [], 0);
  combos.sort((a, b) => b.guess - a.guess);
  for (const c of combos.slice(0, 6)) {
    const taps = c.plans.flatMap((p) => p.taps).sort((a, b) => a.tick - b.tick);
    const run = replay(field, taps);
    if (!best || run.score().total > best.run.score().total) best = { taps, run, used: c.used };
  }
  if (!best) {
    const run = replay(field, []);
    best = { taps: [], run, used: 0 };
  }
  return best;
}

const planner: Bot = { name: 'planner', play: (field) => planSky(field).run };

/* People, as far as we can guess them: seconds for time, board units for aim (a glider is 50 long). */
const NOVICE_HANDS: Hands = { horizon: 1.5, lead: 0.45, aim: 34, timing: 0.2, blind: 0.18, late: LATE, waste: 0.35, naive: true };
const CASUAL_HANDS: Hands = { horizon: 1.9, lead: 0.55, aim: 24, timing: 0.15, blind: 0.08, late: LATE, waste: 0.15, naive: false };
const READER_EYES: Eyes = { horizon: 4, commit: 1.5, aim: 18, timing: 0.14 };

export const BOTS: Record<BotName, Bot> = {
  idle,
  random,
  onsquad,
  onlamps,
  reflex,
  novice: pathPlayer('novice', NOVICE_HANDS),
  onpath: pathPlayer('onpath', {
    horizon: 1.6,
    lead: 0.5,
    aim: 0,
    timing: 0,
    blind: 0,
    late: LATE,
    waste: 0,
    naive: false,
  }),
  reader: reader('reader', READER_EYES),
  planner,
};

export const CASUAL = pathPlayer('casual', CASUAL_HANDS);
export const EXPERT = reader('expert', { horizon: 7, commit: 1.7, aim: 9, timing: 0.08 });

/**
 * The same people in a world that runs `k` times as fast. Their eyes and hands do not get faster, so
 * every delay of theirs costs them k times as many ticks.
 */
export function inFasterWorld(k: number): { novice: Bot; casual: Bot; reader: Bot } {
  const hands = (h: Hands): Hands => ({ ...h, horizon: h.horizon * k, lead: h.lead * k, timing: h.timing * k, late: [h.late[0] * k, h.late[1] * k] });
  return {
    novice: pathPlayer('novice', hands(NOVICE_HANDS)),
    casual: pathPlayer('casual', hands(CASUAL_HANDS)),
    reader: reader('reader', { ...READER_EYES, horizon: READER_EYES.horizon * k, commit: READER_EYES.commit * k, timing: READER_EYES.timing * k }),
  };
}
