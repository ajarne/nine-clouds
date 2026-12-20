/**
 * Builds the table of skies that ship with the game.
 *
 * Boards are generated, judged alone (judge.ts) and then combined. A sky only gets in when the
 * bots confirm that it is winnable, that Cloud 9 is within reach, that doing nothing or hammering
 * the squad fails, that a first-timer still gets something home, and that the mark for the first
 * light works from the moment the sky has settled.
 *
 *   node tools/make-skies.ts [how many] [out]     writes the table, and how it came about to evidence/skies.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { BOTS, CASUAL, planSky } from '../src/sim/bots.ts';
import { makeBoard } from '../src/sim/gen.ts';
import { judgeBoard } from '../src/sim/judge.ts';
import { lessonOf } from '../src/sim/lesson.ts';
import { BOARDS } from '../src/sim/rules.ts';
import { makeSky } from '../src/sim/sky.ts';

const want = Number(process.argv[2] ?? 366);
const out = process.argv[3] ?? 'src/sim/skies.ts';
const t0 = Date.now();

const next = [1, 1, 1];
const stats = { built: [0, 0, 0], kept: [0, 0, 0], skies: 0, refused: {} as Record<string, number> };
function nextBoard(level: number): number {
  for (;;) {
    const seed = next[level]!++;
    const b = makeBoard(seed, level);
    if (!b) continue;
    stats.built[level]!++;
    if (judgeBoard(b).ok) {
      stats.kept[level]!++;
      return seed;
    }
  }
}

function write(): void {
  const head = [
    '/**',
    ' * Skies that passed the play test. Written by tools/make-skies.ts, do not edit by hand.',
    " * Each row: board seeds for night, twilight and dawn, then the autopilot's score and clouds used.",
    ' */',
    'export const SKIES: ReadonlyArray<readonly [number, number, number, number, number]> = [',
  ];
  writeFileSync(out, [...head, ...rows.map((r) => `  [${[...r.seeds, r.par, r.used].join(', ')}],`), '];', ''].join('\n'));
}

const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
const tried = new Set<string>();
const rows: Array<{ seeds: number[]; par: number; used: number }> = [];
/* Boards that were part of a refused sky get one more chance in other company. */
const spare: number[][] = [[], [], []];
const draw = (level: number): number => (spare[level]!.length > 24 ? spare[level]!.shift()! : nextBoard(level));

while (rows.length < want) {
  const seeds: number[] = [];
  for (let k = 0; k < BOARDS; k++) seeds.push(draw(k));
  stats.skies++;
  const sky = makeSky('try', seeds);
  const refuse = (why: string): void => {
    stats.refused[why] = (stats.refused[why] ?? 0) + 1;
    seeds.forEach((s, k) => {
      if (!tried.has(`${k}:${s}`)) {
        tried.add(`${k}:${s}`);
        spare[k]!.push(s);
      }
    });
  };
  if (lessonOf(sky.field).from > sky.field.open + 6) {
    refuse('mark');
    continue;
  }
  const best = planSky(sky.field);
  const par = best.run.score();
  if (par.home < 5 || par.total < 9500 || par.total > 10250) {
    refuse('par');
    continue;
  }
  if (!par.triples) {
    refuse('no triple');
    continue;
  }
  if (BOTS.idle.play(sky.field, 1).score().home > 0) {
    refuse('idle');
    continue;
  }
  const squad = [1, 2, 3, 4, 5, 6].map((s) => BOTS.onsquad.play(sky.field, s).score().home);
  if (mean(squad) > 0.4) {
    refuse('on squad');
    continue;
  }
  const novice = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => BOTS.novice.play(sky.field, s * 97).score().home);
  const casual = [1, 2, 3, 4, 5, 6].map((s) => CASUAL.play(sky.field, s * 193).score().home);
  if (mean(novice) < 0.8 || mean(novice) > 2.4) {
    refuse('novice');
    continue;
  }
  if (mean(casual) < 2.2 || mean(casual) > 4) {
    refuse('casual');
    continue;
  }
  rows.push({ seeds, par: par.total, used: par.used });
  if (rows.length % 10 === 0) {
    write();
    console.log(`${rows.length}/${want} after ${((Date.now() - t0) / 1000).toFixed(0)} s`, JSON.stringify(stats));
  }
}

write();
mkdirSync('evidence', { recursive: true });
writeFileSync('evidence/skies.json', JSON.stringify({ wanted: want, boardsBuilt: stats.built, boardsKept: stats.kept, skiesTried: stats.skies, refused: stats.refused }, null, 1));
console.log('done', rows.length, JSON.stringify(stats), `${((Date.now() - t0) / 1000).toFixed(0)} s`);
