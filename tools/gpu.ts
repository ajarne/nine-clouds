/**
 * What a frame costs at each quality level, drawn by the processor (no graphics card here).
 * The absolute numbers say nothing about a real laptop, the ratios say how far the game can step down.
 *
 *   node tools/gpu.ts     writes evidence/levels.json
 */
import { GAME, keep, launch } from './browser.ts';
import { STEPPER } from './stepper.ts';

const b = await launch();
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const rows: string[] = [];
const ms: number[] = [];
for (const q of [4, 3, 2, 1, 0]) {
  const ratio = [0.5, 0.75, 1, 1, 1][q]!;
  await page.goto(`${GAME}?manual&q=${q}&dpr=${ratio}`);
  await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
  await page.evaluate(STEPPER);
  const r = (await page.evaluate(`(() => {
    for (let i = 0; i < 30; i++) window.__step(1 / 60, false);
    nine.start();
    window.__until(() => nine.n > 560);
    for (const [x, y] of [[420, 420], [800, 450], [1150, 420]]) nine.place(x, y);
    for (let i = 0; i < 60; i++) window.__step(1 / 60, false);
    const gl = nine.renderer.gl;
    const px = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    nine.draw(); sync();
    const t = [];
    for (let i = 0; i < 8; i++) { const a = performance.now(); nine.draw(); sync(); t.push(performance.now() - a); }
    t.sort((a, b) => a - b);
    return { ms: t[4], w: nine.canvas.width, h: nine.canvas.height, clouds: nine.stage.frame.clouds.length, lamps: nine.stage.frame.lamps.filter((l) => l.on > 0.1).length };
  })()`)) as { ms: number; w: number; h: number; clouds: number; lamps: number };
  rows.push(`level ${q}: ${r.w}x${r.h}, ${r.clouds} clouds, ${r.lamps} lamps, ${r.ms.toFixed(0)} ms`);
  console.log(rows[rows.length - 1]);
  ms[q] = Math.round(r.ms);
}
await b.close();
keep('levels', { ms });
