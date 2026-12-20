/**
 * Is the game too calm, and what would it cost to hurry? Writes evidence/pace.json.
 *
 *   node tools/pace.ts [every n-th sky for the flights]
 *
 *  1. How soon may the first light come before a first flight gets harder?
 *  2. Is the mark that newcomers get to see right, at every moment and on every sky?
 *  3. Where do the seconds of a flight go, and how long is the longest wait for a light?
 *  4. What would a faster world do to people whose eyes and hands stay the same?
 */
import { inFasterWorld, passCentre } from '../src/sim/bots.ts';
import { compileField, type Field } from '../src/sim/field.ts';
import { lessonOf, lostToFirst } from '../src/sim/lesson.ts';
import { Rng } from '../src/sim/math.ts';
import { BOARD_H, BOARD_W, DT, OPENING } from '../src/sim/rules.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { LOOK, RUSH, tempo } from '../src/sim/tempo.ts';
import { keep } from './browser.ts';

const each = Number(process.argv[2] ?? 3);
const all = SKIES.map((r, i) => makeSky(`s${i}`, r.slice(0, 3)));
const some = all.filter((_, i) => i % each === 0);
const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
const at = (a: number[], p: number): number => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))]!;
const round = (v: number, d = 2): number => Number(v.toFixed(d));
/** The path from its very beginning, which is how flights started at first. */
const WHOLE = 99;

type Trio = ReturnType<typeof inFasterWorld>;
/** Mean number of gliders home for three kinds of people, and how often the first light catches a first-timer. */
function fly(fields: Field[], who: Trio): { novice: number; casual: number; reader: number; firstLight: number } {
  const home = { novice: [] as number[], casual: [] as number[], reader: [] as number[] };
  let hit = 0;
  fields.forEach((f, i) => {
    const lamp = f.pairLamp[f.pairStart[f.first]!]!;
    for (let r = 0; r < 6; r++) {
      const seed = (i + 1) * 1009 + r * 7919;
      const a = who.novice.play(f, seed);
      home.novice.push(a.score().home);
      if ([...a.groundedBy].some((l, g) => l === lamp && a.groundedAt[g]! < f.first + 480)) hit++;
      home.casual.push(who.casual.play(f, seed).score().home);
      if (r < 2) home.reader.push(who.reader.play(f, seed).score().home);
    }
  });
  return { novice: round(mean(home.novice)), casual: round(mean(home.casual)), reader: round(mean(home.reader)), firstLight: round(hit / home.novice.length, 3) };
}

/* 1. The opening. */
const openings = [WHOLE, 3.4, 2.5, 2, 1.5, 1.2].map((s) => {
  const fields = some.map((k) => compileField(k.boards, true, s));
  const row = { opening: s, wait: round(mean(fields.map((f) => (f.first - f.start) * DT)), 1), ...fly(fields, inFasterWorld(1)) };
  console.log(`first light after ${row.wait.toFixed(1)} s: first try ${row.novice} home, practised ${row.casual}, reader ${row.reader}; the first light catches a first-timer in ${(100 * row.firstLight).toFixed(0)}%`);
  return row;
});

/* 2. The mark, on every sky, at every moment while it is shown. */
let wrong = 0;
let wrongAtFirst = 0;
/* The same moments with a finger that lands up to 40 units beside the mark (2.5% of the width of the
   screen), and with one that lands anywhere. */
const TRIES = 10;
const BESIDE = 40;
let beside = 0;
let anywhere = 0;
const rng = new Rng(9);
const shown: number[] = [];
const left: number[] = [];
for (const { field: f, boards } of all) {
  const l = lessonOf(f);
  shown.push((l.from - f.start) * DT);
  left.push((f.first - l.from) * DT);
  let bad = false;
  for (let n = l.from; n <= l.until && !bad; n++) bad = lostToFirst(f, l.lamp, n, l.x, l.y) > 0;
  if (bad) wrong++;
  for (let k = 0; k < TRIES; k++) {
    const n = Math.round(rng.range(l.from, l.until));
    const way = rng.range(0, 2 * Math.PI);
    const d = BESIDE * Math.sqrt(rng.range(0, 1));
    if (lostToFirst(f, l.lamp, n, l.x + d * Math.cos(way), l.y + d * Math.sin(way)) === 0) beside++;
    if (lostToFirst(f, l.lamp, n, rng.range(0, BOARD_W), rng.range(0, BOARD_H)) === 0) anywhere++;
  }
  /* Our first version: the middle of the lit stretch, shown as soon as the squad came into view. */
  const old = compileField(boards, true, WHOLE);
  const c = passCentre(old, l.lamp, old.first + 60);
  if (lostToFirst(old, l.lamp, old.enter[0]! + 30, c.x, c.y) > 0) wrongAtFirst++;
}
const taps = all.length * TRIES;
const mark = { skies: all.length, wrong, wrongAtFirst, beside: round(beside / taps, 3), anywhere: round(anywhere / taps, 3), shownAfter: round(at(shown, 1), 1), secondsToLight: round(at(left, 0), 1) };
console.log(`the mark fails at some moment on ${wrong} of ${all.length} skies, our first version failed on ${wrongAtFirst}; a tap just beside it works in ${(100 * mark.beside).toFixed(0)}%, a tap anywhere in ${(100 * mark.anywhere).toFixed(0)}%; shown ${mark.shownAfter} s after the tap, ${mark.secondsToLight} s before the light`);

/* 3. Seconds on the clock on the wall. */
const budget = { opening: [] as number[], look: [] as number[], rush: [] as number[], near: [] as number[], landing: [] as number[], total: [] as number[] };
const wait = { plain: [] as number[], now: [] as number[] };
for (const { field: f } of all) {
  const s = { opening: 0, look: 0, rush: 0, near: 0, landing: 0 };
  const home = f.enter[f.boards.length]! - 20;
  const longest = { plain: 0, now: 0 };
  const run = { plain: 0, now: 0 };
  for (let n = f.start; n < f.ticks; n++) {
    const t = tempo(f, n);
    const d = DT / t;
    s[n < f.first ? 'opening' : t === LOOK ? 'look' : n > home ? 'landing' : t === RUSH ? 'rush' : 'near'] += d;
    if (n < f.first || n > home || f.pairStart[n + 1]! > f.pairStart[n]!) run.plain = run.now = 0;
    else {
      run.plain += DT;
      /* Slow motion is time to read the new sky, not waiting. */
      run.now = t === LOOK ? 0 : run.now + d;
    }
    longest.plain = Math.max(longest.plain, run.plain);
    longest.now = Math.max(longest.now, run.now);
  }
  for (const k of ['opening', 'look', 'rush', 'near', 'landing'] as const) budget[k].push(s[k]);
  budget.total.push(s.opening + s.look + s.rush + s.near + s.landing);
  wait.plain.push(longest.plain);
  wait.now.push(longest.now);
}
const seconds = Object.fromEntries(Object.entries(budget).map(([k, v]) => [k, round(at(v, 0.5), 1)]));
const longest = { plain: round(at(wait.plain, 0.5), 1), now: round(at(wait.now, 0.5), 1) };
console.log(`median flight ${seconds.total} s: opening ${seconds.opening}, reading new skies ${seconds.look}, hurrying ${seconds.rush}, lights ${seconds.near}, landing ${seconds.landing}`);
console.log(`longest wait for a light, median: ${longest.plain} s at constant speed, ${longest.now} s now`);

/* 4. A faster world. */
const worlds = [1, 1.1, 1.2, 1.35, 1.5].map((k) => {
  const row = { speed: k, ...fly(some.map((s) => s.field), inFasterWorld(k)) };
  console.log(`world at ${k.toFixed(2)}x: first try ${row.novice} home, practised ${row.casual}, reader ${row.reader}`);
  return row;
});

keep('pace', { skies: some.length, opening: OPENING, openings, mark, seconds, longest, worlds });
