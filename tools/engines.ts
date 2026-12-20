/**
 * Flies the same taps in two unrelated JavaScript engines, V8 and QuickJS, and compares the complete
 * final state. Replays, the second screen and the code to take home rely on this.
 *
 *   node tools/engines.ts [flights]     writes evidence/engines.json
 */
import { fileURLToPath } from 'node:url';
import { getQuickJS } from 'quickjs-emscripten';
import { build } from 'vite';
import { BOTS, CASUAL } from '../src/sim/bots.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { keep } from './browser.ts';

const n = Number(process.argv[2] ?? 120);
const entry = fileURLToPath(new URL('../src/sim/sky.ts', import.meta.url));
const built = await build({
  configFile: false,
  logLevel: 'silent',
  plugins: [{ name: 'replay-too', transform: (code, id) => (id.endsWith('/sky.ts') ? `${code}\nexport { replay } from './run.ts';` : null) }],
  build: { write: false, minify: false, target: 'es2020', lib: { entry, formats: ['iife'], name: 'sim' } },
});
const first = Array.isArray(built) ? built[0]! : built;
if (!('output' in first)) throw new Error('nothing was built');
const { code } = first.output[0];

const vm = (await getQuickJS()).newContext();
const run = (src: string): string => {
  const r = vm.evalCode(src);
  if (r.error) throw new Error(JSON.stringify(vm.dump(r.error)));
  const v = String(vm.dump(r.value));
  r.value.dispose();
  return v;
};
run(`${code}; globalThis.sim = sim; 0`);
let same = 0;
for (let i = 0; i < n; i++) {
  const seeds = SKIES[(i * 17) % SKIES.length]!.slice(0, 3);
  const bot = i % 3 === 0 ? BOTS.random : i % 3 === 1 ? BOTS.novice : CASUAL;
  const here = bot.play(makeSky('x', seeds).field, i + 5);
  const there = run(`(() => { const r = sim.replay(sim.makeSky('x', ${JSON.stringify(seeds)}).field, ${JSON.stringify(here.taps)}); return r.hash() + ':' + r.score().total; })()`);
  if (there === `${here.hash()}:${here.score().total}`) same++;
}
vm.dispose();
console.log(`V8 ${process.versions.v8} against QuickJS: ${same} of ${n} flights end in the identical state with the identical score`);
keep('engines', { flights: n, same });
if (same !== n) process.exitCode = 1;
