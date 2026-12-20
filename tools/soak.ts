/**
 * Plays session after session in a real browser and watches for anything that piles up.
 *
 *   node tools/soak.ts [sessions] [speed] [lose] [out]
 *
 * Every session goes through the real interface: a click on the title, a flight, the name entry,
 * the board, and back. The clock runs `speed` times faster than normal; a bot taps the clouds on
 * the exact tick. Every `lose`-th session (10, 0 = never) loses the GPU context in mid-flight on
 * purpose.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { GAME, launch } from './browser.ts';

const sessions = Number(process.argv[2] ?? 300);
const speed = Number(process.argv[3] ?? 16);
const lose = Number(process.argv[4] ?? 10);
const out = process.argv[5] ?? 'evidence/soak.json';
const base = GAME;

const b = await launch(['--enable-precise-memory-info', '--js-flags=--expose-gc']);
const ctx = await b.newContext({ viewport: { width: 480, height: 270 } });
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 400)));
page.on('console', (m) => {
  if (m.type() === 'error' && !/CONTEXT_LOST|context lost/i.test(m.text())) errors.push(m.text().slice(0, 300));
});
await page.goto(`${base}?q=0&dpr=1&speed=${speed}&idle=${Math.max(1, speed)}`);
await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
const cdp = await ctx.newCDPSession(page);
await cdp.send('HeapProfiler.enable');
const root = await b.newBrowserCDPSession();

const rss = async (): Promise<Record<string, number>> => {
  const out: Record<string, number> = {};
  const { processInfo } = (await root.send('SystemInfo.getProcessInfo')) as { processInfo: Array<{ type: string; id: number }> };
  for (const p of processInfo) {
    try {
      const m = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p.id}/status`, 'utf8'));
      if (m) out[p.type] = (out[p.type] ?? 0) + Math.round(Number(m[1]) / 1024);
    } catch {
      /* process is gone */
    }
  }
  return out;
};

await page.evaluate(`(() => {
  nine.sound.unlock();
  nine.probe.on = true;
  /* A pilot of changing skill: the planner's clouds, some of them forgotten. */
  let taps = [];
  window.__arm = (seed) => { taps = nine.par.taps.filter((_, i) => ((seed * 7 + i * 13) % 5) !== 0); };
  nine.auto = (run) => {
    while (taps.length && taps[0].tick <= run.tick + 1) { const t = taps.shift(); run.tap(t.x, t.y); }
  };
  window.__intervals = [];
  let last = performance.now();
  const loop = (t) => { window.__intervals.push(t - last); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})()`);

interface Sample {
  session: number;
  minutes: number;
  heapMB: number;
  nodes: number;
  listeners: number;
  documents: number;
  gl: Record<string, number>;
  voices: number;
  flights: number;
  rss: Record<string, number>;
  scriptP50: number;
  scriptP99: number;
  frameP50: number;
  frameP95: number;
}
const samples: Sample[] = [];
const q = (a: number[], f: number): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? Number(s[Math.min(s.length - 1, Math.floor(f * s.length))]!.toFixed(2)) : 0;
};
const t0 = Date.now();
async function sample(session: number): Promise<void> {
  for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
  const heap = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
  const dom = (await cdp.send('Memory.getDOMCounters')) as { nodes: number; jsEventListeners: number; documents: number };
  const s = (await page.evaluate(`(() => {
    const r = { voices: nine.sound.voices, flights: nine.store.flights.length, gl: { ...window.__alive }, script: nine.probe.script.splice(0), frames: window.__intervals.splice(0) };
    return r;
  })()`)) as { voices: number; flights: number; gl: Record<string, number>; script: number[]; frames: number[] };
  const x: Sample = {
    session,
    minutes: Number(((Date.now() - t0) / 60000).toFixed(2)),
    heapMB: Number((heap.usedSize / 1048576).toFixed(2)),
    nodes: dom.nodes,
    listeners: dom.jsEventListeners,
    documents: dom.documents,
    gl: s.gl,
    voices: s.voices,
    flights: s.flights,
    rss: await rss(),
    scriptP50: q(s.script, 0.5),
    scriptP99: q(s.script, 0.99),
    frameP50: q(s.frames, 0.5),
    frameP95: q(s.frames, 0.95),
  };
  samples.push(x);
  console.log(
    `${String(session).padStart(4)}  ${x.minutes.toFixed(1)} min  heap ${x.heapMB} MB  nodes ${x.nodes}  listeners ${x.listeners}  gl ${Object.values(x.gl).join('/')}  voices ${x.voices}  flights ${x.flights}  rss ${JSON.stringify(x.rss)}  script p50 ${x.scriptP50} p99 ${x.scriptP99} ms  frame p50 ${x.frameP50} p95 ${x.frameP95} ms  errors ${errors.length}`,
  );
}

/** Written again and again, so that an interrupted run is not lost. */
function write(done: number): void {
  mkdirSync('evidence', { recursive: true });
  writeFileSync(out, JSON.stringify({ sessions: done, speed, lostContexts, errors, samples }, null, 1));
}

const phase = async (p: string): Promise<void> => {
  try {
    await page.waitForFunction(`nine.phase === '${p}'`, undefined, { timeout: process.env.NINE_TRACE ? 10000 : 120000, polling: 50 });
  } catch (e) {
    console.error('Waiting for', p, await page.evaluate('({phase: nine.phase, tick: nine.n, lost: nine.lost, keys: nine.ui.keysOpen, crew: nine.ui.crewOpen})'), errors);
    throw e;
  }
};
let lostContexts = 0;
await sample(0);
for (let s = 1; s <= sessions; s++) {
  if (process.env.NINE_TRACE) console.log('Starting', s, await page.evaluate('nine.phase'));
  await page.evaluate(`window.__arm(${s})`);
  if (s % 3 !== 1 || s === 1) {
    /* Fresh pilot from the title screen. */
    await page.waitForFunction("['title','demo','showranks'].includes(nine.phase) && !nine.wiping", undefined, { timeout: 60000, polling: 50 });
    const x = 240 + (s % 40);
    if (process.env.NINE_TRACE) console.log('Tap', await page.evaluate(`[nine.phase, document.elementFromPoint(${x}, 150)?.outerHTML?.slice(0, 100)]`));
    await page.mouse.click(x, 150);
    if (process.env.NINE_TRACE) console.log('After tap', await page.evaluate('[nine.phase, nine.wiping]'));
  }
  await phase('play');
  if (lose && s % lose === 0) {
    await page.waitForFunction('nine.run && nine.run.tick > 700', undefined, { timeout: 60000, polling: 50 });
    await page.evaluate(`(() => { const x = nine.renderer.gl.getExtension('WEBGL_lose_context'); x.loseContext(); setTimeout(() => x.restoreContext(), 60); })()`);
    lostContexts++;
  }
  await phase('result');
  if (s % 2 === 0) {
    await page.click('.tag');
    for (const k of ['A', 'D', 'A']) await page.click(`.keys [data-k="${k}"]`);
    await page.click('.keys [data-k="ok"]');
  } else await page.click('.save');
  await phase('ranks');
  /* A third fly again, the rest leave. */
  if (s % 3 === 0 && s < sessions) await page.click('.again');
  else await page.click('.done');
  if (s % 10 === 0) {
    await sample(s);
    write(s);
  }
}
await page.waitForTimeout(1500);
await sample(sessions);
write(sessions);
/* Short smoke checks also have a first and last sample, even before steady state. */
const steady = samples.filter((x) => x.session >= Math.min(30, sessions));
const first = steady[0]!;
const last = steady[steady.length - 1]!;
console.log(`sessions ${sessions}, contexts lost and rebuilt ${lostContexts}, errors ${errors.length}`);
console.log(`heap ${first.heapMB} MB after session ${first.session}, ${last.heapMB} MB after session ${last.session}; nodes ${first.nodes} to ${last.nodes}; listeners ${first.listeners} to ${last.listeners}`);
if (errors.length) {
  console.log(errors.slice(0, 5).join('\n'));
  process.exitCode = 1;
}
await b.close();
