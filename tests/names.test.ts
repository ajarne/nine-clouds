import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callsign, isClean, NAME_MAX, tidy } from '../src/store/names.ts';

test('ordinary names pass', () => {
  for (const n of ['Scunthorpe', 'Cassandra', 'Dickens', 'Essex', 'Classic', 'Penistone'.slice(0, 3), 'Grape', 'Analyst', 'Cockburn', 'Titan', 'Sixto', 'Matsushita', 'Hancock', 'Mia', 'Zoe_99', 'Jürgen', 'Çağla', 'Nick', 'Japan', 'Assen', 'Nazir', 'Tsukasa', 'Babich', 'Raccoon', 'Arnold Schwarzenegger', 'Wristwatch', 'Lucky Swift', 'Draping', 'Computational']) {
    assert.ok(isClean(n), n);
  }
});

test('the usual tricks do not', () => {
  for (const n of ['fuck', 'FuCk', 'f.u.c.k', 'fuuuck', 'phuck', 'sh1t', '5h1t', 'a s s', 'a$$', 'b1tch', 'n1gger', 'H1tler', 'k y s', 'xXfuckXx', 'Wh0re', 'p0rn', 'c0ck']) {
    assert.ok(!isClean(n), n);
  }
});

test('every generated callsign is clean and fits', () => {
  for (let i = 0; i < 5000; i++) {
    const c = callsign(i * 2654435761);
    assert.ok(c.length <= NAME_MAX && c.length >= 5, c);
    assert.ok(isClean(c), c);
  }
});

test('tidy keeps names printable', () => {
  assert.equal(tidy('  A<b>lice  '), 'Ablice ');
  assert.equal(tidy('x'.repeat(40)).length, NAME_MAX);
  assert.equal(tidy('José-9'), 'José-9');
});
