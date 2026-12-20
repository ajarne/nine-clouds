/**
 * Is everything a pilot needs on the screen? Somebody looks at still pictures of a sky, writes down
 * where to tap when, and this flies it.
 *
 *   node tools/by-eye.ts                          the flight in EVIDENCE.md
 *   node tools/by-eye.ts look 17 2 150            picture of sky 17, its second part, 150 ticks after the squad enters
 *   node tools/by-eye.ts fly 17 '[[[330,550,500,525]],[],[]]'    flies a plan of your own
 *
 * A plan is one list per part of [leaderX, leaderY, tapX, tapY] in pixels of a 1600 x 900 picture:
 * tap there when the first glider comes by that point of its path.
 */
import { planSky } from '../src/sim/bots.ts';
import { BOARD_W } from '../src/sim/rules.ts';
import { Run } from '../src/sim/run.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { GAME, keep, launch } from './browser.ts';
import { STEPPER } from './stepper.ts';

type Plan = ReadonlyArray<ReadonlyArray<readonly [number, number, number, number]>>;

/** Planned by an agent that saw pictures of this sky and nothing else. */
const SEEDS = [2029, 107105, 140718];
const PLAN: Plan = [
  [[330, 550, 500, 525], [900, 405, 1040, 485]],
  [[425, 628, 530, 440], [860, 291, 994, 430], [1110, 297, 1215, 330]],
  [[365, 281, 425, 310], [625, 500, 870, 492], [1255, 610, 1320, 585]],
];
/** Close enough to "comes by that point". */
const NEAR = 34;

function fly(seeds: readonly number[], plan: Plan): void {
  const { field } = makeSky('by-eye', seeds);
  const todo = plan.flatMap((list, k) => list.map(([lx, ly, x, y]) => ({ lx: lx + k * BOARD_W, ly, x: x + k * BOARD_W, y })));
  const run = new Run(field);
  while (!run.ended) {
    const next = todo[0];
    if (next && Math.hypot(field.gx[run.tick]! - next.lx, field.gy[run.tick]! - next.ly) < NEAR && run.tap(next.x, next.y)) todo.shift();
    run.step();
  }
  const s = run.score();
  const autopilot = planSky(field).run.score().total;
  if (plan === PLAN) keep('by-eye', { home: s.home, clouds: s.used, doubles: s.linings, triples: s.triples, score: s.total, autopilot });
  console.log(`${s.home} of 5 home, ${s.used} clouds, ${s.linings} doubles, ${s.triples} triples, ${s.total} points; the autopilot gets ${autopilot}`);
}

const [what, number = '0', third = '1', ticks = '150'] = process.argv.slice(2);
const seeds = SKIES[Number(number) % SKIES.length]!.slice(0, 3);

if (what === 'look') {
  const b = await launch();
  const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(`${GAME}?manual&q=2&dpr=1`);
  await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 90000 });
  await page.evaluate(STEPPER);
  await page.evaluate(`(() => {
    nine.store.saveSettings({ sky: 's${Number(number)}' });
    nine.enterTitle();
    nine.start();
    while (nine.n < nine.sky.field.enter[${Number(third) - 1}] + ${Number(ticks)}) __step(1 / 60, false);
    __step(1 / 60);
  })()`);
  await page.screenshot({ path: '/tmp/by-eye.png' });
  console.log('/tmp/by-eye.png');
  await b.close();
} else if (what === 'fly') fly(seeds, JSON.parse(third) as Plan);
else fly(SEEDS, PLAN);
