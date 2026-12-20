/**
 * Records the actual handoff and coach replay, with two scripted pilots. For stills, run
 * node tools/race-film.ts. Give an output mp4 to make a silent 16-second insert as well.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { GAME, launch } from './browser.ts';
import { LISTEN, STEPPER } from './stepper.ts';

const out = process.argv[2];
const fps = 30;
const browser = await launch();
const page = await browser.newPage({ viewport: out ? { width: 1920, height: 984 } : { width: 1800, height: 1200 } });
page.on('pageerror', (e) => { throw e; });
await page.goto(`${GAME}?manual&dpr=1&q=4`);
await page.waitForFunction('window.nine !== undefined');
await page.evaluate(STEPPER);
await page.evaluate(LISTEN);
mkdirSync('pictures', { recursive: true });
const movie = out ? spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'veryfast', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] }) : null;
let frames = 0;
async function roll(name: string, seconds: number, still: number): Promise<void> {
  const count = seconds * fps;
  for (let i = 0; i < count; i++) {
    await page.evaluate(`__step(1 / ${fps}, ${!!movie || i === still})`);
    if (movie) {
      const jpeg = await page.screenshot({ type: 'jpeg', quality: 95 });
      if (!movie.stdin.write(jpeg)) await new Promise((ok) => movie.stdin.once('drain', ok));
    } else if (i === still) {
      await page.screenshot({ path: `pictures/${name}.jpg`, type: 'jpeg', quality: 95 });
    }
    frames++;
  }
  console.log(name, frames, await page.evaluate('nine.phase'), await page.evaluate('nine.n'));
}

await page.evaluate(`(() => {
  nine.store.saveSettings({ sky: 's4' });
  nine.enterTitle();
  window.__fly = (skip) => {
    const taps = nine.par.taps.filter((_, i) => i !== skip);
    nine.auto = (run) => {
      while (taps.length && taps[0].tick === run.tick + 1) {
        const {x, y} = taps.shift();
        nine.place(x, y);
      }
    };
    nine.start();
  };
  __fly(1);
  __until(() => nine.phase === 'result');
  nine.save('Mika');
  for (let i = 0; i < 30; i++) __step(1 / 60, false);
})()`);
await roll('ranking', 2, 24);
await page.evaluate("document.querySelector('.challenge').click()");
await roll('handoff', 2, 46);
await page.evaluate("__fly(2); __until(() => nine.run.tick >= 1090)");
await roll('race', 4, 82);
await page.evaluate("__until(() => nine.phase === 'result'); for (let i = 0; i < 100; i++) __step(1 / 60, false)");
assert.equal(await page.evaluate('nine.advice.change.home'), 5);
await roll('tip', 2, 35);
await page.evaluate("document.querySelector('.watch').click()");
await roll('before', 3, 73);
await page.evaluate("document.querySelector('.after').click()");
await roll('coach', 3, 73);
if (movie) {
  movie.stdin.end();
  assert.equal(await new Promise((ok) => movie.on('close', ok)), 0);
}
await browser.close();
