/**
 * Pulls the plug: saves a flight, kills every browser process with SIGKILL the moment the save is
 * confirmed, starts again with the same profile and looks whether the flight is still on the board.
 * Finds the processes with pgrep, so it needs Linux or macOS.
 *
 *   node tools/crash-test.ts [rounds]     writes evidence/crash.json
 */
import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { GAME, keep, launchPersistent } from './browser.ts';

const rounds = Number(process.argv[2] ?? 10);
const url = `${GAME}?q=0&dpr=1`;
const dir = mkdtempSync(`${tmpdir()}/nine-crash-`);
const pids = (): string[] => {
  try {
    return execSync(`pgrep -f -- ${dir}`).toString().trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
};
let kept = 0;
let expected = 0;
let onlyDb = 0;
for (let i = 0; i < rounds; i++) {
  const ctx = await launchPersistent(dir);
  const page = ctx.pages()[0]!;
  await page.goto(url);
  await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
  await page.evaluate('nine.store.ready');
  const have = (await page.evaluate('nine.store.flights.length')) as number;
  const raw = (await page.evaluate("JSON.parse(localStorage.getItem('nine-clouds/flights/v1') ?? '[]').length")) as number;
  if (i > 0) {
    if (have === expected) kept++;
    else console.log(`round ${i}: expected ${expected}, found ${have}`);
    if (raw < have) onlyDb++;
  }
  await page.evaluate(`nine.store.add({ id: 'c${i}', at: Date.now(), sky: nine.sky.id, name: 'Pilot ${i}', score: ${1000 + i}, home: 1, used: 9, linings: 0, taps: [] })`);
  expected = have + 1;
  for (const p of pids()) {
    try {
      process.kill(Number(p), 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  await ctx.close().catch(() => {});
}
const ctx = await launchPersistent(dir);
const page = ctx.pages()[0]!;
await page.goto(url);
await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
await page.evaluate('nine.store.ready');
const have = (await page.evaluate('nine.store.flights.length')) as number;
if (have === expected) kept++;
/* And the other way round: localStorage is gone, the database brings the board back. */
await page.evaluate('localStorage.clear()');
await page.reload();
await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
await page.evaluate('nine.store.ready');
const back = (await page.evaluate('nine.store.flights.length')) as number;
await ctx.close();
console.log(`${kept} of ${rounds} flights survived a SIGKILL right after saving; ${onlyDb} times the database had to fill in for localStorage`);
console.log(`after wiping localStorage the board came back with ${back} of ${expected} flights`);
keep('crash', { rounds, kept, restored: back, expected });
if (kept !== rounds || back !== expected) process.exitCode = 1;
