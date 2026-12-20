/**
 * Plays one flight with real clicks in whatever browser a WebDriver controls. Start one first:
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
  const end = await js<{ clouds: number; home: number; stored: number; errors: string[] }>(
    "return { clouds: nine.run.taps.length, home: nine.run.score().home, stored: JSON.parse(localStorage.getItem('nine-clouds/flights/v1') ?? '[]').length, errors: window.__e }",
  );
  const file = 'evidence/browsers.json';
  const all = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : {};
  /* MiniBrowser is the bare window that comes with WebKit on Linux. */
  const name = capabilities.browserName.toLowerCase().replace('minibrowser', 'webkit');
  keep('browsers', { ...all, [name]: { version: capabilities.browserVersion, ...end } });
  console.log(`${capabilities.browserName} ${capabilities.browserVersion}: ${end.clouds} clouds placed, ${end.home} of 5 home, ${end.stored} flight stored, ${end.errors.length} errors ${end.errors.join('; ')}`);
} finally {
  await ask('DELETE', s).catch(() => {});
  server.close();
}
