import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planSky } from '../src/sim/bots.ts';
import { review } from '../src/sim/coach.ts';
import { skyById } from '../src/sim/daily.ts';
import { changedTap, comparison, Playback } from '../src/sim/playback.ts';
import { replay, Run } from '../src/sim/run.ts';

test('a rival stays on the same tick through slowdowns, skips and rewinds', () => {
  const { field } = skyById('s4');
  const taps = planSky(field).taps;
  const rival = new Playback(field, taps);
  const own = new Run(field);
  const before = own.hash();
  assert.equal(rival.gap(own), 0);
  assert.equal(own.hash(), before, 'a ghost cannot steer the player');
  for (const tick of [field.open, field.first, field.first + 1, field.enter[1]!, field.open, field.first + 120]) {
    const expected = new Run(field);
    let at = 0;
    while (expected.tick < tick) {
      while (at < taps.length && taps[at]!.tick <= expected.tick + 1) {
        expected.tap(taps[at]!.x, taps[at]!.y);
        at++;
      }
      expected.step();
    }
    const here = rival.at(tick + 0.9);
    assert.equal(here.hash(), expected.hash());
    assert.deepEqual(here.score(), expected.score());
  }
  const short = replay(field, []);
  const long = replay(field, taps);
  assert.ok(short.tick < long.tick);
  assert.equal(rival.gap(short), short.score().total - long.score().total, 'an early loss compares final scores');
  assert.equal(rival.gap(long), 0, 'same taps tie');
  assert.equal(new Playback(field, []).gap(long), long.score().total - short.score().total);
});

test('same-tick duplicates stay distinct in a race and a coach replay', () => {
  const { field } = skyById('s1');
  const a = { tick: field.open, x: 410, y: 460 };
  const b = { ...a, tick: a.tick + 80 };
  const tape = new Playback(field, [a, a]);
  assert.deepEqual(tape.at(a.tick).taps, [a, a]);
  assert.deepEqual(changedTap([a, a], [a, b]), { old: a, next: b });
  assert.deepEqual(changedTap([a, a], [a]), { old: a, next: null });
  assert.deepEqual(changedTap([a], [a, a]), { old: null, next: a });
  assert.equal(comparison(field, [a, a], [a]).action, 'Skip this cloud');
  assert.equal(comparison(field, [a], [b]).action, 'Tap later');
  assert.equal(comparison(field, [b], [a]).action, 'Tap earlier');
  assert.equal(comparison(field, [a], [{ ...a, x: 240 }]).action, 'Move a cloud here');
});

test('each version of the replay reaches the exact result shown in its caption', () => {
  const { field } = skyById('s4');
  const plan = planSky(field);
  const run = replay(field, plan.taps.filter((_, i) => i !== 2));
  const { change } = review(run, plan.run.score().total);
  assert.ok(change);
  const clip = comparison(field, run.taps, change.taps);
  assert.equal(clip.action, 'Add a cloud here');
  assert.ok(clip.from < clip.target.tick && clip.to > clip.target.tick);
  assert.equal(clip.original.tape.at(clip.from).hash(), clip.changed.tape.at(clip.from).hash());
  assert.equal(clip.original.tape.at(Infinity).hash(), run.hash());
  assert.equal(clip.changed.tape.at(Infinity).score().total, change.total);
  assert.equal(clip.changed.tape.at(Infinity).score().home, change.home);
  assert.ok(change.home > run.score().home);
});
