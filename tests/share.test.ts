import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { BOTS } from '../src/sim/bots.ts';
import { idOf, skyById } from '../src/sim/daily.ts';
import { Rng } from '../src/sim/math.ts';
import { replay } from '../src/sim/run.ts';
import { callsign, NAME_MAX } from '../src/store/names.ts';
import { decode, encode, linkTo, readLink } from '../src/store/share.ts';
import { qr } from '../src/ui/qr.ts';

const jsQR = createRequire(import.meta.url)('jsqr') as (data: Uint8ClampedArray, w: number, h: number) => { data: string } | null;

/** What a camera would see: black and white pixels, with a little dirt on them. */
function scan(m: boolean[][], px = 4, dirt = 0): string | null {
  const n = (m.length + 8) * px;
  const img = new Uint8ClampedArray(n * n * 4).fill(255);
  const rng = new Rng(5);
  m.forEach((row, y) =>
    row.forEach((on, x) => {
      const v = (rng.next() < dirt ? !on : on) ? 0 : 255;
      for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) img.fill(v, (((y + 4) * px + j) * n + (x + 4) * px + i) * 4, (((y + 4) * px + j) * n + (x + 4) * px + i) * 4 + 3);
    }),
  );
  return jsQR(img, n, n)?.data ?? null;
}

test('a QR code of every size is read back by an independent decoder', () => {
  const sizes = new Set<number>();
  for (let n = 1; n <= 412; n += 9) {
    const text = Array.from({ length: n }, (_, i) => 'https://nine.example/#f=AbC-_09'[i % 31]).join('');
    const m = qr(text);
    sizes.add(m.length);
    assert.equal(scan(m), text, `${n} characters`);
  }
  assert.equal(sizes.size, 15);
  assert.throws(() => qr('x'.repeat(413)));
});

test('a code survives some dirt', () => {
  const text = `https://nine.example/#f=${'q'.repeat(80)}`;
  assert.equal(scan(qr(text), 4, 0.008), text);
});

test('a flight goes into a link and comes back with the same score', () => {
  const rng = new Rng(11);
  let longest = 0;
  for (let i = 0; i < 24; i++) {
    const sky = rng.int(0, 365);
    const { field } = skyById(idOf(sky));
    const run = (i % 2 ? BOTS.random : BOTS.novice).play(field, i);
    const name = i % 3 ? callsign(i) : 'Zoë Ångström 99'.slice(0, NAME_MAX);
    const link = linkTo('https://nine-clouds.example/play/', { sky, name, taps: run.taps });
    longest = Math.max(longest, link.length);
    const back = readLink(new URL(link).hash)!;
    assert.equal(back.sky, sky);
    assert.equal(back.name, name);
    assert.deepEqual(back.taps, run.taps);
    assert.equal(replay(skyById(idOf(back.sky)).field, back.taps).hash(), run.hash());
  }
  assert.ok(longest < 130, `${longest} characters`);
});

test('taps far outside the board are kept, broken codes are refused', () => {
  const far = { sky: 365, name: '', taps: [{ tick: 0, x: -400, y: -200 }, { tick: 6200, x: 5600, y: 1300 }] };
  assert.deepEqual(decode(encode(far)), far);
  const good = encode({ sky: 12, name: 'Paper Kite', taps: [{ tick: 300, x: 500, y: 400 }] });
  let passed = 0;
  for (let i = 0; i < good.length; i++) {
    for (const c of 'AQg_') if (good[i] !== c && decode(good.slice(0, i) + c + good.slice(i + 1))) passed++;
    assert.equal(decode(good.slice(0, i)), null, `cut after ${i}`);
  }
  /* One byte of checksum lets about one damaged code in 256 through; what comes out is still a legal flight. */
  assert.ok(passed <= 2, `${passed} damaged codes passed`);
  for (const junk of ['', '%%%', 'AAAA', 'a'.repeat(500), '____________']) assert.equal(decode(junk), null, junk.slice(0, 12));
});
