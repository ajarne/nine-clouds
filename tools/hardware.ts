/**
 * A real-time duel in a hardware-accelerated browser with an explicit renderer check.
 *   NINE_HARDWARE=1 node tools/hardware.ts
 * CHROME_PATH can select an installed Chrome. Keeps the frame intervals so others can
 * distinguish one bad frame from a slow flight. This does not measure panel latency.
 */
import assert from 'node:assert/strict';
import { GAME, keep, launch } from './browser.ts';
import { skyById } from '../src/sim/daily.ts';
import { planSky } from '../src/sim/bots.ts';
import { replay } from '../src/sim/run.ts';
import { encode } from '../src/store/share.ts';

assert.equal(process.env.NINE_HARDWARE, '1', 'Set NINE_HARDWARE=1 to request acceleration.');
const field = skyById('s4').field;
const plan = planSky(field);
const rival = plan.taps.filter((_, i) => i !== 1);
const taps = plan.taps.filter((_, i) => i !== 2);
const expected = replay(field, taps);
const link = encode({ sky: 4, name: 'Mika', taps: rival });
const browser = await launch();
try {
  const view = { width: 1920, height: 1080 };
  const ctx = await browser.newContext({ viewport: view, offline: true });
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${GAME}#f=${link}`);
  await page.waitForFunction('window.nine !== undefined');
  const card = (await page.evaluate('nine.renderer.card')) as string;
  assert.ok(card && !/swiftshader|llvmpipe|basic render|software|^WebKit WebGL$/i.test(card), card);
  const a = (await page.evaluate(`(() => {
    const taps = ${JSON.stringify(taps)};
    nine.auto = (run) => {
      while (taps.length && taps[0].tick <= run.tick + 1) {
        const {x, y} = taps.shift();
        nine.place(x, y);
      }
    };
    return new Promise(resolve => {
      const dt = [];
      const levels = [];
      let prev = null;
      const frame = now => {
        if (nine.phase !== 'play') {
          if (prev === null) return requestAnimationFrame(frame);
          return resolve({ dt, levels, score: nine.run.score().total, rival: nine.race.ghost.run.score().total,
            hash: nine.run.hash(), endingCanvas: [nine.canvas.width, nine.canvas.height] });
        }
        if (prev !== null) dt.push(Number((now - prev).toFixed(1)));
        prev = now;
        if (levels.at(-1)?.level !== nine.pace.level) levels.push({ frame: dt.length, level: nine.pace.level });
        requestAnimationFrame(frame);
      };
      nine.start();
      requestAnimationFrame(frame);
    });
  })()`)) as { dt: number[]; score: number; hash: number; rival: number; levels: { frame: number; level: number }[] };
  assert.deepEqual(errors, []);
  assert.equal(a.hash, expected.hash());
  assert.equal(a.score, expected.score().total);
  assert.equal(a.rival, replay(field, rival).score().total);
  const sorted = [...a.dt].sort((x, y) => x - y);
  const quantile = (p: number) => sorted[Math.floor((sorted.length - 1) * p)]!;
  const summary = {
    view, card, browser: browser.version(), sky: 's4', score: a.score, rival: a.rival, levels: a.levels,
    frames: a.dt.length, medianMs: quantile(0.5), p95Ms: quantile(0.95), maxMs: quantile(1),
    seconds: Number((a.dt.reduce((s, dt) => s + dt, 0) / 1000).toFixed(1)), errors,
  };
  keep('hardware', { ...summary, intervalsMs: a.dt });
  console.log(summary);
} finally {
  await browser.close();
}
