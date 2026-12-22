/**
 * Does a webcam read a phone? Holds a few hundred passes in front of a made-up camera, tilted, out of
 * focus, with a lamp in the glass, and asks our reader and an independent one. Writes evidence/camera.json.
 *
 *   node tools/camera.ts [pictures per kind of hand]
 *
 * A real camera takes several pictures a second, so one miss costs a visitor about 0.1 s.
 */
import { createRequire } from 'node:module';
import { BOTS } from '../src/sim/bots.ts';
import { idOf, skyById } from '../src/sim/daily.ts';
import { Rng } from '../src/sim/math.ts';
import { callsign } from '../src/store/names.ts';
import { passFor } from '../src/store/share.ts';
import { QrReader } from '../src/ui/read-qr.ts';
import { keep } from './browser.ts';
import { anyHold, view } from './camera-view.ts';

type Reader = (data: Uint8ClampedArray, w: number, h: number, o: { inversionAttempts: 'dontInvert' }) => { data: string } | null;
const jsQR = createRequire(import.meta.url)('jsqr') as Reader;

/** The game searches the square in the middle of a picture with 720 lines. */
const SIDE = 720;
const count = Number(process.argv[2] ?? 400);
const reader = new QrReader();
const rows = ([['steady', 0], ['ordinary', 0.5], ['hasty', 1]] as const).map(([hand, hard], k) => {
  let ours = 0;
  let other = 0;
  let wrong = 0;
  const ms: number[] = [];
  for (let i = 0; i < count; i++) {
    const rng = new Rng(1000 * k + i + 1);
    const sky = rng.int(0, 365);
    const run = BOTS.novice.play(skyById(idOf(sky)).field, i);
    const text = passFor({ sky, name: callsign(i), taps: run.taps });
    const picture = view(text, anyHold(rng, hard), SIDE, SIDE, 77 * i + k);
    const t = performance.now();
    const s = reader.read(picture, SIDE, SIDE);
    ms.push(performance.now() - t);
    if (s?.text === text) ours++;
    else if (s?.text) wrong++;
    if (jsQR(picture, SIDE, SIDE, { inversionAttempts: 'dontInvert' })?.data === text) other++;
  }
  ms.sort((a, b) => a - b);
  const row = { hand, pictures: count, ours, other, wrong, ms: Number(ms[Math.floor(count / 2)]!.toFixed(1)) };
  console.log(row);
  return row;
});
keep('camera', { side: SIDE, rows });
