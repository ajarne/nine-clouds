/**
 * Flies every shipped sky with every kind of player and writes the result to evidence/bots.json.
 *   node tools/bots.ts [skies] [repeats]
 */
import { BOTS, CASUAL, EXPERT, type Bot } from '../src/sim/bots.ts';
import { DT, SQUAD, cloudReached } from '../src/sim/rules.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { keep } from './browser.ts';

const count = Math.min(SKIES.length, Number(process.argv[2] ?? SKIES.length));
const reps = Number(process.argv[3] ?? 6);

const ladder: Array<{ bot: Bot; reps: number; what: string }> = [
  { bot: BOTS.idle, reps: 1, what: 'does nothing' },
  { bot: BOTS.random, reps, what: 'nine clouds anywhere, any time' },
  { bot: BOTS.onsquad, reps, what: 'a cloud on the squad at a steady beat' },
  { bot: BOTS.reflex, reps: 1, what: 'perfect aim, 0.2 s after a glider is lit' },
  { bot: BOTS.onlamps, reps, what: 'covers the next lighthouse, perfectly timed' },
  { bot: BOTS.novice, reps, what: 'first try: one light at a time, late, imprecise, misses some' },
  { bot: CASUAL, reps, what: 'a few tries in: one light at a time, decent hands' },
  { bot: BOTS.onpath, reps: 1, what: 'one light at a time with perfect hands (greedy)' },
  { bot: BOTS.reader, reps: Math.max(1, Math.round(reps / 3)), what: 'looks 4 s ahead for the cloud that stops most, human hands' },
  { bot: EXPERT, reps: Math.max(1, Math.round(reps / 3)), what: 'looks 7 s ahead, steady hands' },
  { bot: BOTS.planner, reps: 1, what: 'knows the whole sky, searches for the best nine' },
];

interface Row {
  name: string;
  what: string;
  runs: number;
  home: number;
  homeDist: number[];
  mean: number;
  p10: number;
  p50: number;
  p90: number;
  max: number;
  cloudDist: number[];
  used: number;
  perCloud: number;
  skyMeans: number[];
}

const rows: Row[] = ladder.map(({ bot, what }) => ({ name: bot.name, what, runs: 0, home: 0, homeDist: Array(SQUAD + 1).fill(0), mean: 0, p10: 0, p50: 0, p90: 0, max: 0, cloudDist: Array(10).fill(0), used: 0, perCloud: 0, skyMeans: [] }));
const scores: number[][] = ladder.map(() => []);
const gaps: number[] = [];
const t0 = Date.now();

for (let i = 0; i < count; i++) {
  const sky = makeSky(`s${i}`, SKIES[i]!.slice(0, 3));
  ladder.forEach(({ bot, reps: n }, b) => {
    const row = rows[b]!;
    let sum = 0;
    for (let r = 0; r < n; r++) {
      const run = bot.play(sky.field, (i + 1) * 1009 + r * 7919);
      const s = run.score();
      row.runs++;
      row.homeDist[s.home]!++;
      row.cloudDist[cloudReached(s.total)]!++;
      row.used += s.used;
      row.perCloud += s.used ? s.stops / s.used : 0;
      scores[b]!.push(s.total);
      sum += s.total;
      if (bot.name === 'planner') for (let k = 1; k < run.taps.length; k++) gaps.push((run.taps[k]!.tick - run.taps[k - 1]!.tick) * DT);
    }
    row.skyMeans.push(Math.round(sum / n));
  });
  if ((i + 1) % 40 === 0) console.log(`${i + 1}/${count} skies, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

rows.forEach((r, b) => {
  const s = scores[b]!.sort((x, y) => x - y);
  const q = (f: number): number => s[Math.min(s.length - 1, Math.floor(f * s.length))]!;
  r.home = r.homeDist.reduce((a, c, i) => a + c * i, 0) / r.runs;
  r.mean = s.reduce((x, y) => x + y, 0) / s.length;
  r.p10 = q(0.1);
  r.p50 = q(0.5);
  r.p90 = q(0.9);
  r.max = s[s.length - 1]!;
  r.used /= r.runs;
  r.perCloud /= r.runs;
});

gaps.sort((a, b) => a - b);
const total = rows.reduce((n, r) => n + r.runs, 0);
const out = {
  skies: count,
  runs: total,
  seconds: (Date.now() - t0) / 1000,
  planGap: { p10: gaps[Math.floor(gaps.length * 0.1)], p50: gaps[Math.floor(gaps.length * 0.5)], p90: gaps[Math.floor(gaps.length * 0.9)] },
  rows,
  hist: Object.fromEntries(rows.map((r, b) => [r.name, histogram(scores[b]!)])),
};
function histogram(s: number[]): number[] {
  const h = Array(44).fill(0) as number[];
  for (const v of s) h[Math.min(43, Math.floor(v / 250))]!++;
  return h;
}
keep('bots', out);
console.log(`${total} flights over ${count} skies in ${out.seconds.toFixed(0)} s`);
console.log('| player | gliders home | none home | all home | mean score | p10 | median | p90 | cloud (median) | lights per cloud |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  console.log(`| ${r.name}: ${r.what} | ${r.home.toFixed(2)} | ${((100 * r.homeDist[0]!) / r.runs).toFixed(0)}% | ${((100 * r.homeDist[SQUAD]!) / r.runs).toFixed(0)}% | ${r.mean.toFixed(0)} | ${r.p10} | ${r.p50} | ${r.p90} | ${cloudReached(r.p50)} | ${r.perCloud.toFixed(2)} |`);
}
