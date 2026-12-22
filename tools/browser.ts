import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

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

/** On a busy machine a browser sometimes needs a second try to start. */
async function twice<T>(start: () => Promise<T>): Promise<T> {
  try {
    return await start();
  } catch (error) {
    console.log(`The browser did not start, trying once more. ${String(error).split('\n')[0]}`);
    return start();
  }
}

export async function launch(extra: string[] = [], without: string[] = []): Promise<Browser> {
  const options = { ...where(), headless: true, args: [...ARGS.filter((a) => !without.includes(a)), ...extra] };
  return twice(() => chromium.launch(options));
}

export async function launchPersistent(dir: string, extra: string[] = []): Promise<BrowserContext> {
  const options = { ...where(), headless: true, args: [...ARGS, ...extra] };
  return twice(() => chromium.launchPersistentContext(dir, options));
}

/** The pixels of a screenshot, unpacked by the browser that took it. */
export async function decodeImage(page: Page, file: Buffer): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const r = (await page.evaluate(`(async () => {
    const picture = await createImageBitmap(await (await fetch('data:image/png;base64,${file.toString('base64')}')).blob());
    const c = new OffscreenCanvas(picture.width, picture.height);
    const x = c.getContext('2d');
    x.drawImage(picture, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let s = '';
    for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode.apply(null, d.subarray(i, i + 32768));
    return { data: btoa(s), width: c.width, height: c.height };
  })()`)) as { data: string; width: number; height: number };
  return { ...r, data: new Uint8ClampedArray(Buffer.from(r.data, 'base64')) };
}

/** Keeps a result where the documents read it: evidence/<name>.json */
export function keep(name: string, data: unknown): void {
  mkdirSync('evidence', { recursive: true });
  writeFileSync(`evidence/${name}.json`, `${JSON.stringify(data, null, 1)}\n`);
}
