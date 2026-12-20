import { passCentre } from './bots.ts';
import { BOARD_W, CLOUDS, DT, SQUAD } from './rules.ts';
import { GROUNDED, Run, type Tap } from './run.ts';

/**
 * One sentence after a flight. It may only claim what has been tried: before it says that a cloud
 * came half a second late, the same flight is flown again with that cloud half a second earlier.
 */
export interface Review {
  tip: string;
  /** Lights stopped per cloud used. */
  perCloud: number;
  /** The change the sentence talks about, how many gliders get home with it, and the points. */
  change: { taps: Tap[]; home: number; total: number } | null;
}

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'] as const;
const SKY = ['first', 'second', 'third'] as const;
const low = (n: number): string => COUNT[n]!.toLowerCase();
const clouds = (n: number): string => `${low(n)} ${n === 1 ? 'cloud' : 'clouds'}`;
const skyOf = (x: number): string => SKY[Math.max(0, Math.min(2, Math.floor(x / BOARD_W)))]!;
const points = (n: number): string => `${n.toLocaleString('en-US')} points`;
const result = (home: number): string => (home === SQUAD ? 'everybody gets home' : `${low(home)} of five ${home === 1 ? 'gets' : 'get'} home`);

/** Small enough for a hand to change, big enough to be told. */
const SHIFTS: ReadonlyArray<readonly [number, string]> = [
  [0.25, 'a moment'],
  [0.5, 'half a second'],
  [1, 'a second'],
];
/** Fewer points are not worth a sentence. */
const WORTH = 250;
const REAIM = 7;

/** The same flight with a single change, and what to say if it helps. */
interface Idea {
  taps: Tap[];
  /** Lower is said first if two ideas help as much. */
  rank: number;
  say: (home: number, more: number) => string;
}

/** Every cloud a little earlier and a little later. */
function shifted(run: Run, say: (tap: Tap, words: string, earlier: boolean) => Idea['say']): Idea[] {
  return run.taps.flatMap((tap, i) =>
    SHIFTS.flatMap(([seconds, words], rank) =>
      [-1, 1]
        .map((way) => ({ way, tick: tap.tick + way * Math.round(seconds / DT) }))
        .filter(({ tick }) => tick >= run.field.open)
        .map(({ way, tick }) => ({ rank, taps: run.taps.map((t, j) => (j === i ? { ...t, tick } : t)), say: say(tap, words, way < 0) })),
    ),
  );
}

/** What could have brought more gliders home. */
function rescues(run: Run): Idea[] {
  const f = run.field;
  const out = shifted(run, (tap, words, earlier) => (home) => `One cloud in the ${skyOf(tap.x)} sky came ${words} too ${earlier ? 'late' : 'early'}. On time, ${result(home)}.`);
  const spare = CLOUDS - run.taps.length;
  const idle = run.clouds.filter((c) => c.stopped === 0).map((c) => c.nth);
  for (let i = 0; i < SQUAD; i++) {
    if (run.status[i] !== GROUNDED) continue;
    const pass = passCentre(f, run.groundedBy[i]!, run.groundedAt[i]!);
    const extra: Tap = { tick: Math.max(f.open, pass.from - Math.round(0.5 / DT)), x: Math.round(pass.x), y: Math.round(pass.y) };
    const there = `in the ${skyOf(extra.x)} sky`;
    if (spare > 0) out.push({ rank: 5, taps: [...run.taps, extra], say: (home) => `You still had ${clouds(spare)}. With one more ${there}, ${result(home)}.` });
    else if (idle.length) {
      const others = run.taps.filter((_, j) => j !== idle[idle.length - 1]);
      const one = idle.length === 1;
      out.push({ rank: 6, taps: [...others, extra], say: (home) => `${COUNT[idle.length]} ${one ? 'cloud' : 'clouds'} stopped no light. With ${one ? 'it' : 'one of them'} ${there}, ${result(home)}.` });
    }
    // Even a cloud credited with a stop can be redundant. If all nine were spent,
    // try aiming on the same beat, then spending that tap at this pass instead.
    if (!spare) {
      const lamp = run.groundedBy[i]!;
      // Try a spot partway up the beam, away from the heat of the lamp. The distance
      // is a search heuristic. The normal light and heat rules judge every candidate.
      const beam = {
        x: Math.round(pass.x + (f.lampX[lamp]! - pass.x) * 0.32),
        y: Math.round(pass.y + (f.lampY[lamp]! - pass.y) * 0.32),
        tick: extra.tick,
      };
      const byTime = run.taps.map((t, j) => ({ t, j, delay: Math.abs(t.tick - extra.tick) }))
        .sort((a, b) => a.delay - b.delay);
      for (const { t, j, delay } of byTime) {
        const move = (target: Tap, rank: number): void => {
          if (t.x === target.x && t.y === target.y) return;
          const when = target.tick === t.tick ? 'at the same moment' : target.tick < t.tick ? 'earlier' : 'later';
          out.push({
            taps: run.taps.map((tap, k) => k === j ? target : tap),
            rank,
            say: (home) => `Aim tap ${low(j + 1)} at this light ${there}, ${when}. Then ${result(home)}.`,
          });
        };
        if (delay <= Math.round(4.5 / DT) && skyOf(t.x) === skyOf(beam.x)) {
          move({ ...beam, tick: t.tick }, REAIM);
          move({ ...extra, tick: t.tick }, REAIM);
        }
        move(beam, REAIM + 1);
      }
    }
  }
  return out;
}

/** Everybody is home already. What could have brought more points. */
function polish(run: Run): Idea[] {
  const without = run.taps.map((tap, i): Idea => ({
    rank: 0,
    taps: run.taps.filter((_, j) => j !== i),
    say: (_, more) => `Everybody is home, and one cloud in the ${skyOf(tap.x)} sky was not needed. Without it you get ${points(more)} more.`,
  }));
  return [...without, ...shifted(run, (tap, words, earlier) => (_, more) => `Everybody is home. With one cloud in the ${skyOf(tap.x)} sky ${words} ${earlier ? 'earlier' : 'later'} you get ${points(more)} more.`)];
}

/** Replay a suffix with the same rules as the live game. Once too many gliders have
 * already crashed, this attempt cannot be the answer and need not run to the end. */
function fly(run: Run, taps: Tap[], until: number, need: number): void {
  let k = run.taps.length;
  const landing = run.field.homeTick[0]!;
  while (run.tick < until && !run.ended) {
    if (run.tick < landing && run.flyingCount < need) return;
    while (k < taps.length && taps[k]!.tick <= run.tick + 1) {
      run.tap(taps[k]!.x, taps[k]!.y);
      k++;
    }
    run.step();
  }
}

/** Cache a few snapshots of the pilot's flight. All ideas share this exact prefix
 * through the tick before the first differing tap, including any earlier clouds. */
function trials(run: Run) {
  const spacing = Math.round(2 / DT);
  const prefix = [new Run(run.field)];
  const start = run.field.start;
  return (taps: Tap[], need: number): Run => {
    // Edits reuse the pilot’s unmodified tap objects. Stop before *any* input on
    // the changed tick so simultaneous taps can never be applied twice.
    let k = 0;
    while (k < taps.length && taps[k] === run.taps[k]) k++;
    const first = Math.min(taps[k]?.tick ?? Infinity, run.taps[k]?.tick ?? Infinity);
    const slot = Math.floor((first - start - 1) / spacing);
    while (prefix.length <= slot) {
      const snapshot = prefix.at(-1)!.clone();
      fly(snapshot, run.taps, snapshot.tick + spacing, 0);
      prefix.push(snapshot);
    }
    const candidate = prefix[slot]!.clone();
    fly(candidate, taps, Infinity, need);
    return candidate;
  };
}

/** Flies one idea after the other and stops for breath in between, so that the picture can go on. */
export function* reviewing(run: Run, autopilot: number): Generator<void, Review> {
  const s = run.score();
  const perCloud = s.used ? s.stops / s.used : 0;
  const plain = (tip: string): Review => ({ tip, perCloud, change: null });
  if (s.used === 0) return plain('Tap where a light crosses the dotted line. A cloud there hides your squad.');
  const full = s.home === SQUAD;
  if (full && s.total > autopilot) return plain('Everybody is home, and you have beaten the autopilot.');
  if (full && s.total === autopilot) return plain('Everybody is home, with exactly as many points as the autopilot.');

  let best: { idea: Idea; home: number; total: number; taps: Tap[] } | null = null;
  const trial = trials(run);
  // The easiest explanation wins ties. A full squad is unbeatable in rescue mode.
  const ideas = full ? polish(run) : rescues(run).sort((a, b) => a.rank - b.rank);
  for (const idea of ideas) {
    if (!full && best?.home === SQUAD) break;
    const taps = [...idea.taps].sort((a, b) => a.tick - b.tick);
    const candidate = trial(taps, full ? SQUAD : (best?.home ?? s.home) + 1);
    yield;
    if (!candidate.ended) continue;
    const { home, total } = candidate.score();
    if (idea.rank >= REAIM && total < s.total) continue;
    if (full ? home < SQUAD || total < s.total + WORTH : home <= s.home) continue;
    if (!best || (full ? total > best.total : home > best.home)) best = { idea, home, total, taps };
  }
  if (best) return { tip: best.idea.say(best.home, best.total - s.total), perCloud, change: { taps: best.taps, home: best.home, total: best.total } };

  if (full && s.linings + s.triples < 3) return plain('Everybody is home. Where two lights cross, one cloud stops both: that is worth 400, and it saves a cloud.');
  if (full) return plain(`Everybody is home. The autopilot has ${points(autopilot)} in this sky.`);
  if (s.used === CLOUDS) return plain('You ran out of clouds. Where two lights cross, one cloud stops both.');
  return plain('Before you tap, look for the next light too. One cloud can often stop both.');
}

/** The same without a pause. */
export function review(run: Run, autopilot: number): Review {
  const steps = reviewing(run, autopilot);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
