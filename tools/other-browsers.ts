/**
 * Plays one flight with real clicks in whatever browser a WebDriver controls, then holds a phone's code
 * up to the camera of the booth and opens the window for the audience. The camera is a canvas, everything behind
 * it is real. Start a driver first:
 *
 *   geckodriver --port 4444                              Firefox
 *   safaridriver --port 4444                             Safari, after `safaridriver --enable`
 *   node tools/other-browsers.ts [port] [file for a picture]
 *
 * Adds a line to evidence/browsers.json. CAPABILITIES may hold JSON for the driver, such as the path
 * of the browser.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { BOTS } from '../src/sim/bots.ts';
import { idOf, skyById, skyIndexOfDay } from '../src/sim/daily.ts';
import { passFor } from '../src/store/share.ts';
import { qr } from '../src/ui/qr.ts';
import { keep } from './browser.ts';

const [port = '4444', picture = ''] = process.argv.slice(2);
const driver = `http://127.0.0.1:${port}`;
const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(driver + path, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body ?? {}) : null });
  const { value } = (await r.json()) as { value: T & { error?: string; message?: string } };
  if (value && typeof value === 'object' && value.error) throw new Error(`${path}: ${value.error} ${value.message ?? ''}`.slice(0, 400));
  return value;
}

const server = createServer((_, res) => void readFile('dist/nine-clouds.html').then((data) => res.writeHead(200, { 'content-type': 'text/html' }).end(data)));
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const { sessionId, capabilities } = await ask<{ sessionId: string; capabilities: { browserName: string; browserVersion: string } }>('POST', '/session', {
  capabilities: { alwaysMatch: JSON.parse(process.env.CAPABILITIES ?? '{}') as object },
});
const s = `/session/${sessionId}`;
const js = <T>(script: string): Promise<T> => ask<T>('POST', `${s}/execute/sync`, { script, args: [] });
const click = async (x: number, y: number): Promise<void> => {
  await ask('POST', `${s}/actions`, {
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }],
  });
};
const until = async (test: string, seconds: number): Promise<void> => {
  for (let t = 0; t < seconds; t += 0.1) {
    if (await js(`return !!(${test})`)) return;
    await sleep(100);
  }
  throw new Error(`never happened: ${test}`);
};

try {
  await ask('POST', `${s}/window/rect`, { width: 960, height: 640 });
  await ask('POST', `${s}/url`, { url: `http://localhost:${(server.address() as { port: number }).port}/?q=1&dpr=1` });
  await until('window.nine', 60);
  await js("window.__e = []; addEventListener('error', (e) => __e.push(String(e.message))); addEventListener('unhandledrejection', (e) => __e.push(String(e.reason)))");
  const at = (x: string, y: string): Promise<[number, number]> => js(`const [x, y] = nine.view.toScreen(${x}, ${y}); const k = innerWidth / nine.canvas.width; return [x * k, y * k]`);
  await click(480, 200);
  await until('nine.phase === "play" && nine.marking', 30);
  await click(...(await at('nine.mark.x', 'nine.mark.y')));
  const plan = await js<Array<{ tick: number; x: number; y: number }>>('return nine.par.taps');
  let k = 1;
  while (await js('return nine.phase === "play"')) {
    const n = await js<number>('return nine.n');
    while (k < plan.length && plan[k]!.tick <= n + 12) {
      await click(...(await at(String(plan[k]!.x), String(plan[k]!.y))));
      k++;
    }
    await sleep(30);
  }
  await until('nine.phase === "result"', 60);
  await sleep(6000);
  if (picture) writeFileSync(picture, Buffer.from(await ask<string>('GET', `${s}/screenshot`), 'base64'));
  await js("document.querySelector('.save').click()");
  await until('nine.phase === "ranks"', 30);
  const flown = await js<{ clouds: number; home: number; stored: number }>(
    "return { clouds: nine.run.taps.length, home: nine.run.score().home, stored: JSON.parse(localStorage.getItem('nine-clouds/flights/v1') ?? '[]').length }",
  );

  /* A phone in the queue has flown the same sky. Its code sways a little in front of the camera. */
  const sky = skyIndexOfDay();
  const phone = BOTS.novice.play(skyById(idOf(sky)).field, 3);
  await js(`const m = ${JSON.stringify(qr(passFor({ sky, name: 'Ana', taps: phone.taps.slice() })).map((row) => row.map(Number)))};
    const c = (window.__lens = document.createElement('canvas')), g = c.getContext('2d');
    [c.width, c.height] = [1280, 720];
    let t = 0;
    const draw = () => {
      t++;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#6d6a66';
      g.fillRect(0, 0, 1280, 720);
      g.translate(640 + Math.sin(t / 9) * 20, 360);
      g.rotate(0.12 + Math.sin(t / 14) * 0.04);
      const s = 400 / (m.length + 8);
      g.fillStyle = '#fff';
      g.fillRect(-200, -200, 400, 400);
      g.fillStyle = '#111';
      m.forEach((row, y) => row.forEach((on, x) => on && g.fillRect(-200 + (x + 4) * s, -200 + (y + 4) * s, s + 0.4, s + 0.4)));
    };
    draw();
    setInterval(draw, 66);
    MediaDevices.prototype.getUserMedia = async () => c.captureStream(15);
    nine.toTitle(true);`);
  await until('nine.phase === "title"', 60);
  await js("dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }))");
  await until("[...document.querySelectorAll('.crew button')].some((b) => b.textContent === 'Camera')", 20);
  await js("[...document.querySelectorAll('.crew button')].find((b) => b.textContent === 'Camera').click()");
  await js("dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }))");
  await until('nine.store.flights.some((f) => f.phone)', 60);
  const camera = await js<number>('return nine.store.flights.find((f) => f.phone).score');
  if (camera !== phone.score().total) throw new Error(`the booth says ${camera}, the phone ${phone.score().total}`);
  const errors = await js<string[]>('return window.__e');

  /* The window for the audience shows both, and flies one of them. */
  const { handle } = await ask<{ handle: string }>('POST', `${s}/window/new`, { type: 'window' });
  await ask('POST', `${s}/window`, { handle });
  await ask('POST', `${s}/url`, { url: `http://localhost:${(server.address() as { port: number }).port}/?board&q=1&dpr=1` });
  await until('window.nine && document.querySelectorAll(".b-list li").length', 60);
  await until('/Ana/.test(document.querySelector(".b-list").textContent) && nine.n > 60', 60);
  const end = { ...flown, camera, board: await js<number>('return nine.store.flights.length'), errors };
  const file = 'evidence/browsers.json';
  const all = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : {};
  /* MiniBrowser is the bare window that comes with WebKit on Linux. */
  const name = capabilities.browserName.toLowerCase().replace('minibrowser', 'webkit');
  keep('browsers', { ...all, [name]: { version: capabilities.browserVersion, ...end } });
  console.log(`${capabilities.browserName} ${capabilities.browserVersion}: ${end.clouds} clouds placed, ${end.home} of 5 home, ${end.stored} flight stored, ${end.camera} points read off a phone, ${end.board} flights on the audience window, ${end.errors.length} errors ${end.errors.join('; ')}`);
} finally {
  await ask('DELETE', s).catch(() => {});
  server.close();
}
