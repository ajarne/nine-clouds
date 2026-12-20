/**
 * Films the real game frame by frame: the clock only moves when a frame has been taken, so the
 * result plays at full speed even though this machine has no GPU.
 *
 *   film.ts out.mp4 [WxH] [fps] [quality] [script]
 *
 * script: "title:4 fly:planner fly:casual result:5 save:Ada ranks:3"
 */
import { execFileSync, spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { GAME, launch } from './browser.ts';
import { BOTS, CASUAL, EXPERT } from '../src/sim/bots.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { LISTEN, PERFORM, STEPPER } from './stepper.ts';

const [out = '/tmp/film.mp4', size = '960x540', fpsArg = '30', q = '3', script = 'title:3 fly:planner result:5'] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number) as [number, number];
const fps = Number(fpsArg);
const b = await launch();
const page = await b.newPage({ viewport: { width: w, height: h } });
page.on('pageerror', (e) => console.log('[error]', String(e.stack ?? e).slice(0, 900)));
await page.goto(`${process.env.URL_BASE ?? GAME}?manual&dpr=1&q=${q}`);
await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
await page.evaluate(STEPPER);
await page.evaluate(LISTEN);
const silent = `${out}.silent.mp4`;
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'veryfast', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
let frames = 0;
const t0 = Date.now();
async function roll(seconds: number, until?: string): Promise<void> {
  const n = Math.round(seconds * fps);
  for (let i = 0; i < n; i++) {
    const done = await page.evaluate(`(() => { window.__pilot(${1 / fps}); window.__step(${1 / fps}); return ${until ?? 'false'}; })()`);
    const jpg = await page.screenshot({ type: 'jpeg', quality: 92 });
    if (!ff.stdin.write(jpg)) await new Promise((ok) => ff.stdin.once('drain', ok));
    frames++;
    if (done) break;
  }
}
for (const part of script.split(' ')) {
  const [cmd, arg] = part.split(':') as [string, string];
  if (cmd === 'title') await roll(Number(arg));
  else if (cmd === 'fly') {
    /* The bot flies the sky here in Node; the page gets its taps and repeats the flight. */
    const index = Number(((await page.evaluate('nine.sky.id')) as string).slice(1));
    const bot = { casual: CASUAL, expert: EXPERT }[arg] ?? BOTS[arg as keyof typeof BOTS] ?? BOTS.planner;
    const taps = bot.play(makeSky('film', SKIES[index]!.slice(0, 3)).field, Number(process.env.SEED ?? 11)).taps;
    await page.evaluate(`window.__taps = ${JSON.stringify(taps)}; nine.start()`);
    await roll(75, "nine.phase === 'result'");
  } else if (cmd === 'result' || cmd === 'ranks') await roll(Number(arg));
  else if (cmd === 'save') await page.evaluate(`nine.save('${arg}')`);
  console.log(part, frames, 'frames', ((Date.now() - t0) / 1000).toFixed(0), 's');
}
ff.stdin.end();
await new Promise((ok) => ff.on('close', ok));
const pcm = `${out}.pcm`;
writeFileSync(pcm, Buffer.from((await page.evaluate(`${PERFORM}(${frames / fps})`)) as string, 'base64'));
await b.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcm, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', out]);
rmSync(silent);
rmSync(pcm);
console.log(out, (frames / fps).toFixed(1), 's');
