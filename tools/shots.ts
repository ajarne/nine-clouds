/**
 * Pictures of every state, taken from the finished game.
 *
 *   node tools/shots.ts [WxH] [quality 0 to 4] [names that begin with ..., with commas]
 *
 * They go to pictures/, which is not in the repository. The ones that the documents show are copied
 * to docs/images/ when they are taken at the usual size.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import type { BrowserContext, Page } from 'playwright-core';
import { BOTS, CASUAL, EXPERT } from '../src/sim/bots.ts';
import { review } from '../src/sim/coach.ts';
import { cloudReached } from '../src/sim/rules.ts';
import type { Tap } from '../src/sim/run.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { callsign } from '../src/store/names.ts';
import { encode } from '../src/store/share.ts';
import { GAME, launch } from './browser.ts';
import { STEPPER } from './stepper.ts';

const [size = '1600x900', q = '4', only = ''] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number) as [number, number];
mkdirSync('pictures', { recursive: true });
mkdirSync('docs/images', { recursive: true });
/** Pictures that the documents show. */
const SHOWN: Record<string, string> = { '05-two-lights': 'flight', '10-result': 'result', '15-second-screen-live': 'second-screen' };
const b = await launch();

/** A stand-in: names under .example never belong to anybody. */
const HOME = 'home=https://nine-clouds.example/';

async function open(ctx: BrowserContext, query: string): Promise<Page> {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('[error]', String(e.stack ?? e).slice(0, 900)));
  await page.goto(`${GAME}?${query}`);
  await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 90000 });
  await page.evaluate(STEPPER);
  return page;
}
const want = (name: string): boolean => !only || only.split(',').some((o) => name.startsWith(o));
async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate('window.__step(1 / 60)');
  await page.waitForTimeout(60);
  const path = `pictures/${name}.jpg`;
  await page.screenshot({ path, type: 'jpeg', quality: 90 });
  const shown = SHOWN[name];
  if (shown && size === '1600x900') copyFileSync(path, `docs/images/${shown}.jpg`);
  console.log(path);
}
const until = (page: Page, test: string, limit = 90): Promise<unknown> => page.evaluate(`window.__until(() => ${test}, ${limit})`);

/* The sky of the day and some people who have already flown it. */
const day = await b.newContext({ viewport: { width: w, height: h } });
const probe = await open(day, `manual&q=0&dpr=0.2&${HOME}`);
const id = (await probe.evaluate('nine.sky.id')) as string;
const row = SKIES[Number(id.slice(1))]!;
const field = makeSky(id, row.slice(0, 3)).field;
const par = BOTS.planner.play(field, 1).taps;
const flights = Array.from({ length: 31 }, (_, i) => {
  const run = (i % 9 === 4 ? BOTS.reader : i % 3 === 0 ? BOTS.novice : CASUAL).play(field, 300 + i);
  const s = run.score();
  return { id: `x${i}`, at: Date.now() - (31 - i) * 95000, sky: id, name: callsign(9100 + i * 47), score: s.total, home: s.home, used: s.used, linings: s.linings + s.triples, taps: run.taps };
});
await probe.evaluate(`localStorage.setItem('nine-clouds/flights/v1', ${JSON.stringify(JSON.stringify(flights))})`);
await probe.close();

/** A flight that is fun to look at: somebody who loses one or two and still gets far. */
function human(home: number, seedFrom = 1): Tap[] {
  for (let s = seedFrom; s < seedFrom + 400; s++) {
    const run = CASUAL.play(field, s);
    const sc = run.score();
    if (sc.home === home && sc.linings + sc.triples >= 3 && run.groundedAt.every((t) => t < 0 || t > field.enter[1]!) && review(run, 0).change && cloudReached(sc.total) >= 5) return run.taps;
  }
  return par;
}
const mine = human(3);
const board = (n: number): string => `nine.n > nine.sky.field.enter[${n}]`;
const aged = (test: string, seconds: number): string => `(() => { const c = nine.run.clouds.find((c) => ${test}); return c && (nine.n - c.born) / 120 > ${seconds}; })()`;

if (['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14'].some(want)) {
  const page = await open(day, `manual&q=${q}&dpr=1`);
  await page.evaluate('for (let i = 0; i < 260; i++) window.__step(1 / 60, false)');
  if (want('01')) await shot(page, '01-title');

  await page.evaluate(`window.__taps = []; nine.start()`);
  await until(page, 'nine.n > nine.mark.until - 60');
  if (want('02')) await shot(page, '02-first-light');

  await page.evaluate(`window.__taps = ${JSON.stringify(par)}`);
  await until(page, aged('c.nth === 0', 1.5));
  if (want('03')) await shot(page, '03-first-cloud');
  await until(page, aged('c.nth === 0', 0) + ' && nine.run.clouds[0].life - (nine.n - nine.run.clouds[0].born) / 120 < 0.3');
  if (want('04')) await shot(page, '04-cloud-wears-off');
  await until(page, aged(`c.stopped >= 2 && ${board(1)} && c.born > nine.sky.field.enter[1]`, 2.1));
  if (want('05')) await shot(page, '05-two-lights');
  await until(page, aged(`c.stopped >= 3 && c.born > nine.sky.field.enter[2]`, 1.2));
  await page.evaluate('for (let i = 0; i < 12; i++) window.__step(1 / 60, false)');
  if (want('06')) await shot(page, '06-three-lights');
  await until(page, "nine.run.homeAt.filter((x) => x >= 0).length >= 3");
  if (want('07')) await shot(page, '07-landing');
  await until(page, "nine.phase === 'result'");
  await page.evaluate('for (let i = 0; i < 200; i++) window.__step(1 / 60, false)');
  if (want('08')) await shot(page, '08-cloud-nine');
  await page.evaluate('nine.enterTitle()');

  /* An ordinary flight, with losses. */
  await page.evaluate(`window.__taps = ${JSON.stringify(mine)}; for (let i = 0; i < 30; i++) window.__step(1 / 60, false); nine.start()`);
  await until(page, 'nine.run.groundedAt.some((x) => x >= 0)');
  await page.evaluate('for (let i = 0; i < 17; i++) window.__step(1 / 60, false)');
  if (want('09')) await shot(page, '09-grounded');
  await until(page, "nine.phase === 'result'");
  await page.evaluate('for (let i = 0; i < 160; i++) window.__step(1 / 60, false)');
  if (want('10')) await shot(page, '10-result');
  await page.click('.tag');
  for (const k of ['M', 'I', 'K', 'A']) await page.click(`.keys [data-k="${k}"]`);
  await page.evaluate('for (let i = 0; i < 20; i++) window.__step(1 / 60, false)');
  if (want('11')) await shot(page, '11-callsign');
  await page.click('.keys [data-k="ok"]');
  await page.evaluate('for (let i = 0; i < 40; i++) window.__step(1 / 60, false)');
  if (want('12')) await shot(page, '12-ranking');
  await page.evaluate('nine.crew(true); for (let i = 0; i < 40; i++) window.__step(1 / 60, false)');
  if (want('13')) await shot(page, '13-booth-settings');
  await page.evaluate('nine.crew(false); nine.enterTitle()');
  await until(page, "nine.phase === 'demo' && nine.demo.run.groundedAt.some((x) => x >= 0)");
  await page.evaluate('for (let i = 0; i < 22; i++) window.__step(1 / 60, false)');
  if (want('14')) await shot(page, '14-demo');
  await page.close();
}

if (want('15') || want('16')) {
  /* The second screen next to a real game window. */
  const game = await open(day, 'manual&q=0&dpr=0.2');
  const second = await open(day, `board&manual&q=${q}&dpr=1`);
  const brave = human(4, 900);
  await game.evaluate(`for (let i = 0; i < 30; i++) window.__step(1 / 60, false); window.__taps = ${JSON.stringify(brave)}; nine.start()`);
  await second.waitForTimeout(100);
  for (let i = 0; i < 4000; i++) {
    const there = await game.evaluate(`(() => { for (let k = 0; k < 12; k++) { window.__pilot(1 / 60); window.__step(1 / 60, false); } const c = nine.run.clouds.find((c) => c.born > nine.sky.field.enter[2] && c.stopped >= 2); return !!c && (nine.n - c.born) / 120 > 1.4; })()`);
    await second.waitForTimeout(4);
    await second.evaluate('for (let k = 0; k < 12; k++) window.__step(1 / 60, false)');
    if (there || (await game.evaluate("nine.phase !== 'play'"))) break;
  }
  await second.evaluate('for (let k = 0; k < 24; k++) window.__step(1 / 60, false)');
  if (want('15')) await shot(second, '15-second-screen-live');
  await game.evaluate('nine.enterTitle()');
  await second.waitForTimeout(100);
  await second.evaluate('for (let k = 0; k < 600; k++) window.__step(1 / 60, false)');
  if (want('16')) await shot(second, '16-second-screen-replay');
  await second.close();
  await game.close();
}

if (want('17') || want('18')) {
  const tall = await b.newContext({ viewport: { width: 900, height: 1600 } });
  const page = await open(tall, `manual&q=${q}&dpr=1&${HOME}`);
  await page.evaluate(`localStorage.setItem('nine-clouds/flights/v1', ${JSON.stringify(JSON.stringify(flights))}); nine.store.reload(); for (let i = 0; i < 30; i++) window.__step(1 / 60, false); window.__taps = ${JSON.stringify(EXPERT.play(field, 3).taps)}; nine.start()`);
  await until(page, aged('c.stopped >= 2 && c.born > nine.sky.field.enter[1]', 2));
  if (want('17')) await shot(page, '17-portrait-play');
  await until(page, "nine.phase === 'result'");
  await page.evaluate('for (let i = 0; i < 200; i++) window.__step(1 / 60, false)');
  if (want('18')) await shot(page, '18-portrait-result');
}

if (want('19')) {
  /* What a friend sees who has been sent the code. */
  const phone = await b.newContext({ viewport: { width: 900, height: 1600 } });
  const page = await open(phone, `manual&q=${q}&dpr=1#f=${encode({ sky: Number(id.slice(1)), name: 'Mika', taps: mine })}`);
  await page.evaluate('for (let i = 0; i < 260; i++) window.__step(1 / 60, false)');
  await shot(page, '19-challenge-on-a-phone');
}
await b.close();
