/**
 * Does every text fit, on every screen somebody might use? Fills each screen of the game with the
 * longest texts it can ever show and measures them: nothing may leave the screen, cover something
 * else or be too small to read.
 *
 *   node tools/layout.ts [words in the name of a screen size] [folder for pictures]
 */
import { mkdirSync } from 'node:fs';
import type { Page } from 'playwright-core';
import { GAME, launch } from './browser.ts';
import { STEPPER } from './stepper.ts';

const SCREENS: Array<[string, number, number]> = [
  ['laptop', 1366, 768],
  ['full hd', 1920, 1080],
  ['wide', 2560, 1080],
  ['old projector', 1024, 768],
  ['kiosk', 1080, 1920],
  ['tablet', 820, 1180],
  ['phone', 390, 844],
  ['small phone', 360, 640],
  ['phone sideways', 844, 390],
];
const direct = !!process.argv[1]?.endsWith('layout.ts');
const only = (direct && process.argv[2]) || '';
const folder = (direct && process.argv[3]) || '';
/** Smallest height of a letter's box we call readable, in CSS pixels. */
const SMALLEST = 11.5;
const MIKA = 'Wwwwwww Mmmmmm';
const step = (seconds: number): string => `for (let i = 0; i < ${Math.round(seconds * 60)}; i++) __step(1 / 60, false); __step(1 / 60);`;

/** Every screen, with the longest content it can have. */
const STATES: Array<[string, string]> = [
  ['title', `nine.visit = null; nine.enterTitle(); ${step(0.6)}`],
  ['title of somebody who was challenged', `nine.visit = { id: 'x', at: 0, sky: nine.sky.id, name: '${MIKA}', score: 9999, home: 5, used: 5, linings: 5, taps: [] }; nine.enterTitle(); nine.visit = null; ${step(0.6)}`],
  ['first light', `nine.start(); nine.ui.race.reset('${MIKA}'); nine.ui.race.show(-12345); __until(() => nine.n > nine.mark.until - 60, 20); ${step(0.1)}`],
  ['second light', `nine.place(nine.mark.x, nine.mark.y); __until(() => nine.sayFor > 0, 20); ${step(0.5)}`],
  [
    'result',
    `nine.phase = 'result'; nine.ui.result({ replay: true, cloud: 8, total: 8888, lines: [['5 of 5 gliders home', '5,000'], ['Full squad', '500'], ['4 clouds stopped two lights', '1,600'], ['2 clouds stopped three lights', '1,600'], ['3 close calls', '300'], ['2 clouds left over', '1,000'], ['58 seconds of light stopped', '576']], coach: 'Everybody is home. Where two lights cross, one cloud stops both: that is worth 400, and it saves a cloud.', stat: 'Lights stopped per cloud: 1.4. Autopilot: 2.0.', prize: 'Show this to the booth crew', note: '128th place today, 12,345 short of beating ${MIKA}', name: '${MIKA}' }, () => {}); ${step(3)}`,
  ],
  ['coach', `nine.ui.clip(true, 'Move a cloud here', 12345, 5); ${step(0.6)}`],
  ['keyboard', `nine.ui.closeClip(); nine.ui.openKeys(); nine.ui.typed = '${MIKA}'; nine.ui.drawTyped('Not on this board. Try another one.'); ${step(0.6)}`],
  [
    'ranking',
    `nine.ui.closeKeys(); nine.phase = 'ranks'; nine.ui.ranks('128th today', [['Autopilot', 0], ...Array.from({ length: 6 }, (_, i) => ['${MIKA}', i + 1]), ['${MIKA}', 128]].map(([name, place]) => ({ place, name, cloud: 8, score: 8888, me: place === 128, par: place === 0, pin: place === 2 })), true, 'https://nine-clouds.example/play/#f=' + 'x'.repeat(79)); ${step(1)}`,
  ],
  ['settings', `nine.store.settings.home = 'https://nine-clouds.example/play/'; for (let i = 0; i < 9; i++) nine.store.flights.push({ id: 'x' + i, at: i, sky: nine.sky.id, name: '${MIKA}', score: 9999 - i, home: 5, used: 5, linings: 5, taps: [] }); nine.crew(true); ${step(0.6)}`],
];

interface Box {
  what: string;
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
}

/** All words on the screen, as boxes around their lines. Runs in the page. */
const MEASURE = `(() => {
  const out = [];
  /* A panel that covers everything else is the only thing anybody sees. */
  const top = nine.ui.crewOpen ? '#ui .crew' : '#ui';
  const walk = document.createTreeWalker(document.querySelector(top), NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim()) continue;
    const e = n.parentElement;
    let seen = true;
    for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.2) seen = false; }
    if (!seen) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const b = r.getBoundingClientRect();
    if (b.width < 1) continue;
    const style = getComputedStyle(e);
    /* Large letters of the display face fill about two thirds of their box. */
    const air = style.fontFamily.includes('Bagel') ? b.height * 0.17 : 0;
    out.push({ what: n.data.trim().slice(0, 50), x: b.x, y: b.y + air, w: b.width, h: b.height - 2 * air, size: parseFloat(style.fontSize) });
  }
  if (!nine.ui.crewOpen) for (const e of document.querySelectorAll('#ui .qr, #ui .ladder, #ui .hud .stock, #ui .hud .squad')) {
    let seen = true;
    for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.2) seen = false; }
    const b = e.getBoundingClientRect();
    if (seen && b.width) out.push({ what: '<' + e.getAttribute('class') + '>', x: b.x, y: b.y, w: b.width, h: b.height, size: 99 });
  }
  return out;
})()`;

export function faults(boxes: Box[], w: number, h: number, scrolls = false): string[] {
  const out: string[] = [];
  for (const b of boxes) {
    if (b.x < -0.5 || b.y < -0.5 || b.x + b.w > w + 0.5 || (b.y + b.h > h + 0.5 && !scrolls)) out.push(`"${b.what}" leaves the screen`);
    if (b.size < SMALLEST) out.push(`"${b.what}" is only ${b.size.toFixed(1)} px`);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      /* Line boxes are taller than letters, so a little overlap in height means nothing. */
      if (ox > 2 && oy > Math.min(a.h, b.h) * 0.3) out.push(`"${a.what}" and "${b.what}" overlap`);
    }
  }
  return out;
}

export async function checkLayouts(browser: Awaited<ReturnType<typeof launch>>, say: (line: string) => void): Promise<number> {
  let bad = 0;
  const url = GAME;
  for (const [name, w, h] of SCREENS) {
    if (!name.includes(only)) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page: Page = await ctx.newPage();
    page.on('pageerror', (e) => {
      bad++;
      say(`script error on ${name}: ${String(e).slice(0, 200)}`);
    });
    await page.goto(`${url}?manual&q=0&dpr=0.2`);
    await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 90000 });
    await page.evaluate(STEPPER);
    for (const [state, js] of STATES) {
      await page.evaluate(`(() => { ${js} })()`);
      const f = faults((await page.evaluate(MEASURE)) as Box[], w, h, state === 'settings' && Math.min(w, h) < 600);
      if (f.length) {
        bad += f.length;
        say(`${name} ${w}x${h}, ${state}: ${f.join('; ')}`);
      }
      if (folder) {
        mkdirSync(folder, { recursive: true });
        await page.waitForTimeout(60);
        await page.screenshot({ path: `${folder}/${name.replace(/ /g, '-')}-${state.replace(/ /g, '-')}.png` });
      }
    }
    await ctx.close();
  }
  return bad;
}

if (direct) {
  const b = await launch();
  const bad = await checkLayouts(b, console.log);
  console.log(bad ? `${bad} faults` : 'every text fits on every screen');
  await b.close();
  if (bad) process.exitCode = 1;
}
