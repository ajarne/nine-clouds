import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTS } from '../src/sim/bots.ts';
import { idOf, skyById } from '../src/sim/daily.ts';
import { Rng } from '../src/sim/math.ts';
import { arrive } from '../src/store/arrivals.ts';
import { encode, fromBooth, linkTo, passFor, readLink, readPass, type Shared } from '../src/store/share.ts';
import type { Flight } from '../src/store/store.ts';
import { qr } from '../src/ui/qr.ts';
import { QrReader } from '../src/ui/read-qr.ts';
import { anyHold, view } from '../tools/camera-view.ts';

const SIDE = 720;
const reader = new QrReader();
const look = (text: string, hard: number, seed: number): string | null | undefined => reader.read(view(text, anyHold(new Rng(seed), hard), SIDE, SIDE, seed), SIDE, SIDE)?.text;

/** A flight that somebody has flown on a phone. */
function flown(sky: number, seed = 3, name = 'Ana'): Shared {
  const run = BOTS.novice.play(skyById(idOf(sky)).field, seed);
  return { sky, name, taps: run.taps.slice() };
}

test('a phone in a steady hand is read at the first look', () => {
  for (let i = 1; i <= 12; i++) {
    const text = passFor(flown(i * 9, i));
    assert.equal(look(text, 0, i), text, `phone ${i}`);
  }
});

test('a tilted, blurred phone with a lamp in the glass is read within three looks', () => {
  for (let i = 1; i <= 8; i++) {
    const text = passFor(flown(i * 7, i));
    assert.ok([0, 100, 200].some((more) => look(text, 0.8, i + more) === text), `phone ${i}`);
  }
});

test('every size of code comes back from a flat picture, upside down too', () => {
  for (let n = 4; n <= 410; n += 29) {
    const text = Array.from({ length: n }, (_, i) => 'https://nine.example/#f=AbC-_09'[i % 31]).join('');
    const m = qr(text);
    const side = (m.length + 8) * 4;
    for (const turned of [false, true]) {
      const picture = new Uint8ClampedArray(side * side * 4).fill(255);
      m.forEach((row, y) =>
        row.forEach((on, x) => {
          if (!on) return;
          for (let j = 0; j < 4; j++) {
            for (let i = 0; i < 4; i++) {
              const at = ((y + 4) * 4 + j) * side + (x + 4) * 4 + i;
              picture.fill(0, (turned ? side * side - 1 - at : at) * 4, (turned ? side * side - 1 - at : at) * 4 + 3);
            }
          }
        }),
      );
      assert.equal(reader.read(picture, side, side)?.text, text, `${n} characters, version ${(m.length - 17) / 4}`);
    }
  }
});

test('nothing is read where there is no code', () => {
  const rng = new Rng(4);
  const noise = Uint8ClampedArray.from({ length: 300 * 300 * 4 }, () => rng.int(0, 255));
  assert.equal(reader.read(noise, 300, 300)?.text ?? null, null);
  assert.equal(reader.read(new Uint8ClampedArray(300 * 300 * 4).fill(180), 300, 300), null);
  assert.equal(reader.read(new Uint8ClampedArray(16), 2, 2), null);
});

test('a pass has a third fewer dots than the link', () => {
  const f = flown(12);
  const link = linkTo('https://ajarne.github.io/nine-clouds/', f, true);
  assert.ok(qr(passFor(f)).length ** 2 < qr(link).length ** 2 * 0.7);
  assert.ok(fromBooth(new URL(link).hash));
  assert.deepEqual(readPass(link), f);
  assert.deepEqual(readPass(passFor(f)), f);
  assert.deepEqual(readLink(`#f=${encode(f)}`), f);
  for (const junk of ['', '9:', '9:AAAA', 'https://example.com/ticket?id=7', 'WIFI:S:hall;;', '#f=', 'x'.repeat(400)]) assert.equal(readPass(junk), null, junk.slice(0, 20));
});

/** The part of the store that the desk needs, without a browser. */
class Shelf {
  flights: Flight[] = [];
  add(f: Flight): Promise<void> {
    this.flights.push(f);
    return Promise.resolve();
  }
  placeOf(sky: string, score: number): number {
    return 1 + this.flights.filter((f) => f.sky === sky && f.score >= score).length;
  }
  twin(sky: string, taps: Flight['taps']): Flight | null {
    return this.flights.find((f) => f.sky === sky && JSON.stringify(f.taps) === JSON.stringify(taps)) ?? null;
  }
}

test('the booth flies what a phone brings, and writes it down once', () => {
  const sky = skyById(idOf(40));
  const shelf = new Shelf();
  const f = flown(40);
  const run = BOTS.novice.play(sky.field, 3);
  const first = arrive(passFor(f), sky, shelf, 1000)!;
  assert.equal(first.kind, 'new');
  assert.ok(first.kind === 'new');
  assert.equal(first.place, 1);
  assert.equal(first.flight.score, run.score().total);
  assert.equal(first.flight.name, 'Ana');
  assert.equal(first.flight.phone, true);
  /* The same flight again, as a link and under another name. */
  const again = arrive(linkTo('https://nine.example/', { ...f, name: 'Ben' }), sky, shelf, 2000)!;
  assert.ok(again.kind === 'known');
  assert.equal(again.flight.name, 'Ana');
  assert.equal(shelf.flights.length, 1);
  /* Somebody else, a little worse or better. */
  const next = arrive(passFor(flown(40, 5, 'Ben')), sky, shelf, 3000)!;
  assert.ok(next.kind === 'new');
  assert.equal(shelf.flights.length, 2);
  assert.equal(next.place, next.flight.score > first.flight.score ? 1 : 2);
});

test('other skies, invitations, rude names and foreign codes do not get on the board', () => {
  const sky = skyById(idOf(40));
  const shelf = new Shelf();
  assert.equal(arrive(passFor(flown(41)), sky, shelf)!.kind, 'elsewhere');
  assert.equal(arrive(passFor({ sky: 40, name: '', taps: [] }), sky, shelf)!.kind, 'blank');
  assert.equal(arrive('https://example.com/', sky, shelf), null);
  assert.equal(shelf.flights.length, 0);
  for (const name of ['sh1t', '', '   ']) {
    const a = arrive(passFor(flown(40, 6 + name.length, name)), sky, shelf)!;
    assert.ok(a.kind === 'new');
    assert.equal(a.flight.name, 'A visitor');
  }
});
