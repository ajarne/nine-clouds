import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTS, planSky } from '../src/sim/bots.ts';
import { lifeAt } from '../src/sim/field.ts';
import { Rng, datan2, dcos, dsin } from '../src/sim/math.ts';
import { CLOUDS, CLOUD_LIFE, DT, RELIGHT_TIME, SQUAD, cloudReached } from '../src/sim/rules.ts';
import { GROUNDED, Run, replay } from '../src/sim/run.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';

const sky = (i: number) => makeSky(`s${i}`, SKIES[i % SKIES.length]!.slice(0, 3));

test('own trigonometry agrees with Math to nine digits', () => {
  const rng = new Rng(7);
  for (let i = 0; i < 20000; i++) {
    const a = rng.range(-40, 40);
    assert.ok(Math.abs(dsin(a) - Math.sin(a)) < 1e-9, `sin ${a}`);
    assert.ok(Math.abs(dcos(a) - Math.cos(a)) < 1e-9, `cos ${a}`);
    const x = rng.range(-5, 5);
    const y = rng.range(-5, 5);
    assert.ok(Math.abs(datan2(y, x) - Math.atan2(y, x)) < 1e-9, `atan2 ${y} ${x}`);
  }
});

test('a flight replays bit for bit from its taps', () => {
  for (let i = 0; i < 12; i++) {
    const s = sky(i);
    const a = BOTS.novice.play(s.field, i + 1);
    const b = replay(s.field, a.taps);
    assert.equal(b.hash(), a.hash());
    assert.deepEqual(b.score(), a.score());
    /* ... also in a sky that was built from scratch. */
    const c = replay(sky(i).field, a.taps);
    assert.equal(c.hash(), a.hash());
  }
});

test('never more than nine clouds, and the clock always stops', () => {
  const s = sky(3);
  const run = new Run(s.field);
  let steps = 0;
  while (!run.ended) {
    run.tap(steps % 1600, 400);
    run.step();
    assert.ok(++steps < 20000);
  }
  assert.equal(run.clouds.length, CLOUDS);
  assert.equal(run.tap(1, 1), false);
});

test('a lamp grounds one glider and then needs time to relight', () => {
  for (let i = 0; i < 10; i++) {
    const s = sky(i);
    const run = replay(s.field, []);
    const byLamp = new Map<number, number[]>();
    for (let g = 0; g < SQUAD; g++) {
      if (run.status[g] !== GROUNDED) continue;
      const l = run.groundedBy[g]!;
      byLamp.set(l, [...(byLamp.get(l) ?? []), run.groundedAt[g]!]);
    }
    for (const at of byLamp.values()) {
      at.sort((a, b) => a - b);
      for (let k = 1; k < at.length; k++) assert.ok((at[k]! - at[k - 1]!) * DT >= RELIGHT_TIME);
    }
  }
});

test('clouds burn off early next to a lamp', () => {
  const s = sky(0);
  const f = s.field;
  assert.ok(lifeAt(f, f.lampX[0]!, f.lampY[0]!, 0) < CLOUD_LIFE * 0.4);
  assert.equal(lifeAt(f, f.lampX[0]! - 5000, 0, 0), CLOUD_LIFE);
});

test('score adds up and maps to clouds 1 to 9', () => {
  for (let i = 0; i < 8; i++) {
    for (const b of [BOTS.random, BOTS.novice, BOTS.onpath]) {
      const s = b.play(sky(i).field, i).score();
      assert.equal(s.total, s.homePts + s.lostPts + s.fullPts + s.liningPts + s.closePts + s.keptPts + s.shadePts);
      assert.ok(cloudReached(s.total) >= 1 && cloudReached(s.total) <= 9);
    }
  }
  assert.equal(cloudReached(0), 1);
  assert.equal(cloudReached(8999), 8);
  assert.equal(cloudReached(9000), 9);
  assert.equal(cloudReached(12000), 9);
});

test('shipped skies are winnable: the planner still gets what the table says', () => {
  for (let i = 0; i < SKIES.length; i += Math.ceil(SKIES.length / 20)) {
    const row = SKIES[i]!;
    const p = planSky(sky(i).field);
    const s = p.run.score();
    assert.equal(s.home, SQUAD, `sky ${i}`);
    assert.equal(s.total, row[3], `sky ${i} par`);
    assert.ok(s.total >= 9000, `sky ${i} reaches cloud nine`);
    assert.equal(s.used, row[4], `sky ${i} clouds`);
    assert.ok(s.used <= CLOUDS);
  }
});
