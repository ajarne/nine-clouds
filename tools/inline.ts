/**
 * After `vite build`:
 *  - dist/nine-clouds.html and booth/nine-clouds.html: the complete game in one file. Copy it to a booth laptop and
 *    double-click it; no server, no installation, no network.
 *  - dist/sw.js: gets the list of files to keep for offline use when the game is hosted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

/* The portable copy has no neighbouring files. Carry all three notices inside it. */
const gameLicence = readFileSync(join(dist, '../LICENSE'), 'utf8');
writeFileSync(join(dist, 'licences', 'MIT-NineClouds.txt'), gameLicence);
const licences = [gameLicence, ...['OFL-BagelFatOne.txt', 'OFL-Kodchasan.txt'].map((name) =>
  readFileSync(join(dist, 'licences', name), 'utf8'),
)];
if (licences.some((s) => s.includes('*/') || s.toLowerCase().includes('</style'))) throw new Error('Invalid style comment');
const NOTICE = `/*\n${licences.join('\n')}\n*/\n`;
let html = readFileSync(join(dist, 'index.html'), 'utf8');
const css = /<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/.exec(html);
const js = /<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/.exec(html);
if (!css || !js) throw new Error('unexpected index.html');
const style = readFileSync(join(dist, css[1]!), 'utf8').replace(/url\(([^)]+?\.woff2)\)/g, (_, u: string) => {
  const name = u.replace(/["']/g, '').split('/').pop()!;
  const data = readFileSync(join(dist, 'assets', name)).toString('base64');
  return `url(data:font/woff2;base64,${data})`;
});
const code = readFileSync(join(dist, js[1]!), 'utf8');
if (code.includes('</script')) throw new Error('script would end early');
html = html
  .replace(css[0], () => `<style>${NOTICE}${style}</style>`)
  .replace(js[0], '')
  .replace('</body>', () => `<script type="module">${code}</script></body>`)
  .replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="data:image/svg+xml;base64,${readFileSync(join(dist, 'icon.svg')).toString('base64')}">`)
  .replace(/<link rel="modulepreload"[^>]*>/g, '');
writeFileSync(join(dist, 'nine-clouds.html'), html);
/* The same file is kept in the repository, for everybody who only wants to play. */
mkdirSync(join(dist, '../booth'), { recursive: true });
writeFileSync(join(dist, '../booth/nine-clouds.html'), html);

const files = walk(dist)
  .map((f) => relative(dist, f).replaceAll('\\', '/'))
  /* The picture for link previews is for other websites, not for players. */
  .filter((f) => f !== 'sw.js' && f !== 'nine-clouds.html' && f !== 'share.jpg' && !f.endsWith('.map'));
const version = createHash('sha256').update(files.map((f) => readFileSync(join(dist, f), 'latin1')).join()).digest('hex').slice(0, 12);
const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
  .replace('__VERSION__', version)
  .replace("['__FILES__']", JSON.stringify(['./', ...files.map((f) => `./${f}`)]));
writeFileSync(join(dist, 'sw.js'), sw);

const kb = (f: string): string => `${(statSync(join(dist, f)).size / 1024).toFixed(0)} kB`;
console.log(`dist/nine-clouds.html ${kb('nine-clouds.html')}, offline list of ${files.length} files, version ${version}`);
