import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTS } from '../src/sim/bots.ts';
import { review, reviewing } from '../src/sim/coach.ts';
import { skyById } from '../src/sim/daily.ts';
import { changedTap, comparison } from '../src/sim/playback.ts';
import { CLOUDS } from '../src/sim/rules.ts';
import { replay } from '../src/sim/run.ts';

test('a cloud can cover a better crossing even when every one stopped a light', () => {
  const { field } = skyById('s337');
  const pilot = BOTS.onpath.play(field, 27726165);
  assert.equal(pilot.score().home, 4);
  assert.equal(pilot.clouds.length, CLOUDS);
  assert.ok(pilot.clouds.every((c) => c.stopped > 0));
  const before = pilot.hash();
  const { change, tip } = review(pilot, Infinity);
  assert.ok(change);
  assert.match(tip, /tap nine.*same moment/);
  const { old, next } = changedTap(pilot.taps, change.taps);
  assert.deepEqual(old, pilot.taps[8]);
  assert.equal(next?.tick, old?.tick);
  assert.deepEqual(change.taps.slice(0, 8), pilot.taps.slice(0, 8));
  assert.equal(change.home, 5);
  assert.equal(change.total, 7635);
  const r = replay(field, change.taps);
  assert.equal(r.score().total, change.total);
  assert.equal(r.score().home, change.home);
  assert.equal(pilot.hash(), before);
});

test('moving an earlier tap later accounts for which cloud gets the ninth bonus', () => {
  const { field } = skyById('s87');
  const pilot = BOTS.reflex.play(field, 9607708);
  const original = pilot.taps.map(tap => ({ ...tap }));
  const { change } = review(pilot, Infinity);
  assert.ok(change);
  const { old, next } = changedTap(original, change.taps);
  assert.ok(old && next && next.tick > old.tick);
  assert.equal(change.taps.length, original.length);
  assert.deepEqual(change.taps.filter(t => t !== next), original.filter(t => t !== old));
  const clip = comparison(field, original, change.taps);
  assert.equal(clip.action, 'Move a cloud here');
  const after = clip.changed.tape.at(Infinity);
  assert.equal(clip.original.tape.at(Infinity).hash(), pilot.hash());
  assert.equal(after.score().total, change.total);
  assert.equal(after.score().home, change.home);
  assert.ok(change.total >= pilot.score().total && change.home > pilot.score().home);
  assert.deepEqual(pilot.taps, original);
});

test('suspended coach searches stay independent with duplicate taps on a snapshot tick', () => {
  const { field } = skyById('s87');
  const pilot = BOTS.reflex.play(field, 9607708);
  const tap = { tick: field.start + 240, x: 510, y: 430 };
  const duplicate = replay(field, [tap, tap, ...pilot.taps].sort((a, b) => a.tick - b.tick));
  assert.equal(duplicate.taps.filter(t => t.tick === tap.tick).length, 2);
  const gen = reviewing(duplicate, Infinity);
  assert.equal(gen.next().done, false);
  const other = reviewing(pilot, Infinity);
  let result = gen.next();
  while (!result.done) { other.next(); result = gen.next(); }
  assert.deepEqual(result.value, review(duplicate, Infinity));
  if (result.value.change) {
    const { taps, total, home } = result.value.change;
    const verified = replay(field, taps);
    assert.deepEqual(verified.taps, taps);
    assert.equal(verified.score().total, total);
    assert.equal(verified.score().home, home);
  }
});
