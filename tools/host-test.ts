/**
 * Serves the built game from a sub-folder, the way a web host does, and looks whether it opens, asks
 * for nothing that is missing, and still opens when the network is gone after the first visit.
 *
 *   node tools/host-test.ts     writes evidence/host.json
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { keep, launch } from './browser.ts';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
const missing: string[] = [];
const server = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  const file = resolve('dist', `.${path.replace(/^\/games\/nine-clouds\//, '/').replace(/\/$/, '/index.html')}`);
  readFile(file).then(
    (data) => res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(data),
    () => {
      missing.push(path);
      res.writeHead(404).end();
    },
  );
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const { port } = server.address() as { port: number };
const url = `http://localhost:${port}/games/nine-clouds/`;

const b = await launch();
const ctx = await b.newContext({ viewport: { width: 480, height: 270 } });
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
const ready = async (): Promise<string> => {
  await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 90000 });
  return (await page.evaluate("nine.phase + ', typeface ' + document.fonts.check(\"40px 'Bagel Fat One'\")")) as string;
};
await page.addInitScript(() => { void caches.open('neighbor-app'); });
await page.goto(`${url}?q=0&dpr=1`);
const online = await ready();
console.log('online: ', online);
await page.evaluate('navigator.serviceWorker.ready.then(() => true)');
await page.waitForTimeout(1500);
assert.equal(await page.evaluate(() => caches.has('neighbor-app')), true, 'a neighboring site keeps its cache');
/* Nobody answers any more. */
server.closeAllConnections();
await new Promise((ok) => server.close(ok));
await page.reload();
const offline = await ready();
console.log('offline:', offline);
console.log(`missing files: ${missing.join(', ') || 'none'}; script errors: ${errors.length}`);
await b.close();
keep('host', { online: online.startsWith('title'), offline: offline.startsWith('title'), missing: missing.length, errors: errors.length });
if (missing.length || errors.length) process.exitCode = 1;
