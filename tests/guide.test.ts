/**
 * What the game tells its players has to be true: the mark for the first light, the sentence after a
 * flight, and how fast time runs.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTS, CASUAL, planSky } from '../src/sim/bots.ts';
import { review } from '../src/sim/coach.ts';
import { lessonOf, lostToFirst, settled } from '../src/sim/lesson.ts';
import { CLOUDS, DT, OPENING, SQUAD } from '../src/sim/rules.ts';
import { Run, replay } from '../src/sim/run.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { AHEAD, LOOK, RUSH, secondsBetween, tempo } from '../src/sim/tempo.ts';

const sky = (i: number) => makeSky(`s${i}`, SKIES[i % SKIES.length]!.slice(0, 3));
const some = (count: number): number[] => Array.from({ length: count }, (_, k) => Math.floor((k * SKIES.length) / count));

test('whoever taps the mark, at any moment while it is there, gets everybody past the first light', () => {
  for (const i of some(30)) {
    const f = sky(i).field;
    const m = lessonOf(f);
    assert.ok(m.from < m.until, `sky ${i} has a moment for the mark`);
    for (let tick = m.from; tick <= m.until; tick += 10) assert.equal(lostToFirst(f, m.lamp, tick, m.x, m.y), 0, `sky ${i}, tick ${tick}`);
    assert.equal(lostToFirst(f, m.lamp, m.until, m.x, m.y), 0, `sky ${i}, the last moment`);
  }
});

test('the game knows when the first light is dealt with', () => {
  for (const i of some(8)) {
    const f = sky(i).field;
    const m = lessonOf(f);
    const run = new Run(f);
    while (run.tick < m.from) run.step();
    run.tap(m.x, m.y);
    run.step();
    assert.equal(settled(run, m.lamp), true, `sky ${i}, tapped at the mark`);
  }
  /* A cloud in some corner does not count as an answer. */
  for (const i of some(8)) {
    const f = sky(i).field;
    const run = new Run(f);
    while (run.tick < f.open) run.step();
    run.tap(5, 5);
    run.step();
    const { lamp } = lessonOf(f);
    assert.equal(settled(run, lamp), lostToFirst(f, lamp, f.open, 5, 5) === 0, `sky ${i}, tapped in the corner`);
    assert.equal(settled(run, lamp), false, `sky ${i}, the light is still there`);
  }
});

test('a tap before the sky is there costs nothing', () => {
  const run = new Run(sky(1).field);
  while (run.tick + 1 < run.field.open) {
    assert.equal(run.tap(800, 450), false);
    run.step();
  }
  assert.equal(run.taps.length, 0);
  while (run.tick < run.field.open) run.step();
  assert.equal(run.tap(800, 450), true);
});

test('every flight begins with the same few seconds before the first light', () => {
  for (const i of some(30)) {
    const f = sky(i).field;
    assert.ok(Math.abs((f.first - f.start) * DT - OPENING) < 0.02, `sky ${i}`);
    assert.equal(secondsBetween(f, f.start, f.first).toFixed(2), OPENING.toFixed(2));
  }
});

test('time never hurries when a light is near', () => {
  for (const i of some(12)) {
    const f = sky(i).field;
    const ahead = Math.round(AHEAD / DT) - 1;
    const seen = new Set<number>();
    for (let n = f.start; n < f.ticks; n++) {
      const t = tempo(f, n);
      seen.add(t);
      if (t === RUSH) assert.equal(f.pairStart[n], f.pairStart[Math.min(f.ticks, n + ahead)], `sky ${i}, tick ${n}`);
    }
    assert.deepEqual([...seen].sort(), [LOOK, 1, RUSH]);
  }
});

test('the sentence after a flight claims only what comes true', () => {
  const told = { rescued: 0, polished: 0 };
  for (const i of some(6)) {
    const f = sky(i).field;
    const par = planSky(f).run.score().total;
    for (const bot of [BOTS.novice, CASUAL, BOTS.onpath, BOTS.reader]) {
      const run = bot.play(f, i + 1);
      const now = run.score();
      const { tip, change } = review(run, par);
      assert.match(tip, /^[A-Z].*\.$/);
      if (!change) continue;
      const then = replay(f, change.taps);
      const s = then.score();
      assert.equal(s.home, change.home);
      assert.equal(s.total, change.total);
      assert.ok(then.taps.length <= CLOUDS);
      /* One cloud is different or gone, the others are as they were. */
      const same = change.taps.filter((t) => run.taps.some((u) => u.tick === t.tick && u.x === t.x && u.y === t.y)).length;
      assert.ok(change.taps.length - same <= 1);
      if (now.home < SQUAD) {
        told.rescued++;
        assert.ok(s.home > now.home, tip);
        assert.ok(tip.includes(s.home === SQUAD ? 'everybody gets home' : `${['none', 'one', 'two', 'three', 'four'][s.home]} of five`), tip);
      } else {
        told.polished++;
        assert.equal(s.home, SQUAD);
        assert.ok(tip.includes(`${(s.total - now.total).toLocaleString('en-US')} points more`), tip);
      }
    }
  }
  assert.ok(told.rescued >= 5 && told.polished >= 2, JSON.stringify(told));
});
