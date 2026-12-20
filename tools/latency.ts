/**
 * Time from the browser's pointer event to the end of the frame that draws the new cloud.
 * What comes on top at the booth is the same for every game: touch panel, compositor and display.
 *   node tools/latency.ts [taps]
 */
import { GAME, keep, launch } from './browser.ts';

const want = Number(process.argv[2] ?? 120);
const b = await launch();
const page = await b.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`${GAME}?q=0&dpr=1&idle=99`);
await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
await page.evaluate(`(() => {
  nine.probe.on = true;
  window.__gaps = [];
  let last = performance.now();
  const loop = (t) => { if (nine.phase === 'play') window.__gaps.push(t - last); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})()`);
let delays: number[] = [];
let flights = 0;
while (delays.length < want && flights < 60) {
  await page.waitForFunction("['title','demo','showranks'].includes(nine.phase) && !nine.wiping", undefined, { timeout: 60000 });
  await page.mouse.click(160, 100);
  await page.waitForFunction("nine.phase === 'play'", undefined, { timeout: 30000 });
  flights++;
  /* Taps do not count before the sky has settled. */
  await page.waitForFunction('nine.n > nine.sky.field.open + 10', undefined, { timeout: 30000 });
  await page.evaluate('nine.probe.delay.length = 0');
  for (let i = 0; i < 9; i++) {
    await page.mouse.move(60 + i * 22, 60 + (i % 3) * 25);
    await page.waitForTimeout(90 + ((i * 37) % 60));
    await page.mouse.down();
    await page.mouse.up();
  }
  await page.waitForTimeout(250);
  delays = delays.concat((await page.evaluate('nine.probe.delay.splice(0)')) as number[]);
  await page.evaluate("nine.toTitle(true)");
}
const gaps = (await page.evaluate('window.__gaps')) as number[];
const script = (await page.evaluate('nine.probe.script')) as number[];
const q = (a: number[], f: number): number => Number([...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(f * a.length))]!.toFixed(1));
const out = {
  taps: delays.length,
  delayMs: { p50: q(delays, 0.5), p95: q(delays, 0.95), max: q(delays, 1) },
  frameMs: { p50: q(gaps, 0.5), p95: q(gaps, 0.95) },
  scriptMs: { p50: q(script, 0.5), p95: q(script, 0.95), p99: q(script, 0.99) },
  delayInFrames: Number((q(delays, 0.5) / q(gaps, 0.5)).toFixed(2)),
};
keep('latency', out);
console.log(JSON.stringify(out));
await b.close();
