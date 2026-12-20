import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type BrowserContext } from 'playwright-core';

/** The built game, opened from disk like at a booth. */
export const GAME = pathToFileURL(resolve('dist/nine-clouds.html')).href;

/** Draws with the processor, so that the tools give the same pictures on every machine. */
export const SOFTWARE = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const hardware = process.env.NINE_HARDWARE === '1';
const ARGS = [
  ...(hardware ? ['--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] : SOFTWARE),
  '--use-gl=angle',
  '--ignore-gpu-blocklist',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars',
  '--disable-background-networking',
  '--disable-sync',
  '--disable-component-update',
  '--no-first-run',
  '--disable-features=Translate,OptimizationHints,MediaRouter',
];

/** CHROME_PATH if that is set, otherwise the browser that Playwright has downloaded. */
function where(): { executablePath?: string } {
  if (!existsSync(resolve('dist/nine-clouds.html'))) throw new Error('There is no build yet. Run: npm run build');
  if (process.env.CHROME_PATH) return { executablePath: process.env.CHROME_PATH };
  if (existsSync(chromium.executablePath())) return {};
  throw new Error('No browser found. Run once: npx playwright-core install chromium (or set CHROME_PATH to your Chrome)');
}

export async function launch(extra: string[] = [], without: string[] = []): Promise<Browser> {
  return chromium.launch({ ...where(), headless: true, args: [...ARGS.filter((a) => !without.includes(a)), ...extra] });
}

export async function launchPersistent(dir: string, extra: string[] = []): Promise<BrowserContext> {
  return chromium.launchPersistentContext(dir, { ...where(), headless: true, args: [...ARGS, ...extra] });
}

/** Keeps a result where the documents read it: evidence/<name>.json */
export function keep(name: string, data: unknown): void {
  mkdirSync('evidence', { recursive: true });
  writeFileSync(`evidence/${name}.json`, `${JSON.stringify(data, null, 1)}\n`);
}
