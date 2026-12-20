/**
 * The booth case: one HTML file opened from disk, no server, no network, two windows.
 * Checks that the second window follows a live flight to the same final state and gets the result.
 *
 *   node tools/offline-test.ts     writes evidence/offline.json
 */
import { GAME, keep, launchPersistent } from './browser.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const file = process.argv[2] ?? GAME;
const dir = mkdtempSync(`${tmpdir()}/nine-`);
const ctx = await launchPersistent(dir);
if (file.startsWith('file:')) await ctx.setOffline(true);
const errors: string[] = [];
const requests: string[] = [];
ctx.on('request', (r) => {
  if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) requests.push(r.url());
});
const game = ctx.pages()[0] ?? (await ctx.newPage());
await game.setViewportSize({ width: 480, height: 270 });
game.on('pageerror', (e) => errors.push(`game: ${e}`));
await game.goto(`${file}?q=0&dpr=1`);
await game.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
const popup = ctx.waitForEvent('page');
await game.evaluate('nine.openBoard()');
const board = await popup;
board.on('pageerror', (e) => errors.push(`board: ${e}`));
await board.setViewportSize({ width: 480, height: 270 });
await board.waitForFunction('window.nine !== undefined && window.nine.state', undefined, { timeout: 60000 });
console.log('origin', await game.evaluate('location.origin'), 'board', await board.evaluate('location.search'), 'state', JSON.stringify(await board.evaluate('nine.state')));

await game.evaluate(`(() => { nine.start(); let k = 0; const id = setInterval(() => { const r = nine.run; if (!r || nine.phase !== 'play') { if (nine.phase === 'result') clearInterval(id); return; } while (k < nine.par.taps.length && nine.par.taps[k].tick <= nine.n + 2) { nine.place(nine.par.taps[k].x, nine.par.taps[k].y); k++; } }, 4); })()`);
await game.waitForTimeout(9000);
const mid = [await game.evaluate('nine.run.tick'), await board.evaluate('nine.state')] as [number, { tick: number; mode: string; clouds: number }];
console.log('mid flight: game at tick', mid[0], 'board', JSON.stringify(mid[1]), 'behind by', ((mid[0] - mid[1].tick) / 120).toFixed(2), 's');
await game.waitForFunction("nine.phase === 'result'", undefined, { timeout: 150000 });
await board.waitForFunction(`nine.state.tick >= ${await game.evaluate('nine.run.tick')}`, undefined, { timeout: 20000 });
const a = (await game.evaluate('({ hash: nine.run.hash(), score: nine.run.score().total, clouds: nine.run.clouds.length })')) as { hash: number };
const c = (await board.evaluate('nine.state')) as { hash: number };
console.log('end: game', JSON.stringify(a), 'board', JSON.stringify(c), a.hash === c.hash ? 'SAME STATE' : 'DIFFERENT');
await game.evaluate("nine.save('Ada')");
await board.waitForTimeout(800);
console.log('board list:', JSON.stringify(await board.evaluate("[...document.querySelectorAll('.b-list li')].map(l => l.textContent)")));
console.log('requests that left the machine:', requests.length, 'errors:', errors.length, errors.join(' | ').slice(0, 500));
const same = a.hash === c.hash;
keep('offline', { behindSeconds: Number(((mid[0] - mid[1].tick) / 120).toFixed(2)), sameState: same, requests: requests.length, errors: errors.length });
if (!same || requests.length || errors.length) process.exitCode = 1;
await ctx.close();
