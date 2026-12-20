import './ui/style.css';
import { App } from './app.ts';
import { Sound } from './audio/sound.ts';
import { BoardScreen } from './board/board.ts';
import { alive } from './render/gl.ts';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('sky') as HTMLCanvasElement;
const root = document.getElementById('ui')!;

async function boot(): Promise<void> {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  /* The title is cut from the typeface, so the typeface has to be there first. */
  await Promise.allSettled([document.fonts.load("400 100px 'Bagel Fat One'", 'NINE CLOUDS'), document.fonts.load("700 40px 'Kodchasan'", 'Cloud 9'), document.fonts.load("500 40px 'Kodchasan'", 'Cloud 9')]);
  /* Let the browser show that something is coming before the graphics card gets busy. */
  await new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok)));
  const quality = q.has('q') ? Number(q.get('q')) : null;
  const app = q.has('board')
    ? new BoardScreen(canvas, root, quality)
    : new App(canvas, root, new Sound(), { quality, speed: Number(q.get('speed') ?? 1), idle: Number(q.get('idle') ?? 1) });
  Object.assign(window, { nine: app, __alive: alive });
  const fit = (): void => {
    /* Never fewer than 200 pixels across, and always the shape of the window. */
    const k = Math.max(q.has('dpr') ? Number(q.get('dpr')) : app.pace.ratio, 200 / Math.max(1, Math.min(innerWidth, innerHeight)));
    canvas.width = Math.max(2, Math.round(innerWidth * k));
    canvas.height = Math.max(2, Math.round(innerHeight * k));
  };
  app.onResize = fit;
  fit();
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('wait')?.remove()));
  addEventListener('resize', fit);
  if (!q.has('manual')) {
    const loop = (t: number): void => {
      app.frame(t);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

/** A booth screen must not fall asleep between two pilots. */
function stayAwake(): void {
  const ask = (): void => {
    if (document.visibilityState === 'visible') void navigator.wakeLock?.request('screen').catch(() => {});
  };
  addEventListener('pointerdown', ask, { once: true });
  document.addEventListener('visibilitychange', ask);
}

/** Nobody is there to press reload: if something breaks for good, start over by itself. */
function watchdog(): void {
  let strikes = 0;
  const strike = (): void => {
    if (++strikes < 8) return;
    const last = Number(sessionStorage.getItem('nine-reload') ?? 0);
    if (Date.now() - last < 20000) return;
    sessionStorage.setItem('nine-reload', String(Date.now()));
    location.reload();
  };
  addEventListener('error', strike);
  addEventListener('unhandledrejection', strike);
  setInterval(() => (strikes = Math.max(0, strikes - 1)), 2000);
}

if (import.meta.env.PROD) {
  watchdog();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) void navigator.serviceWorker.register('./sw.js').catch(() => {});
}
stayAwake();
boot().catch((e: unknown) => {
  root.innerHTML = '<p style="padding:2em;font:700 24px sans-serif"></p>';
  root.firstElementChild!.textContent = e instanceof Error ? e.message : String(e);
  throw e;
});
