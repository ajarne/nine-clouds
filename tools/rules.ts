/**
 * What is a rule good for? Takes it away and lets the bots fly. Writes evidence/rules.json.
 *
 *   node tools/rules.ts [every n-th sky]
 *
 * Lamps are hot: a cloud next to one burns off early. Without that rule the best recipe would be to
 * smother one lighthouse after the other, which needs no look at the sky.
 */
import { BOTS, CASUAL } from '../src/sim/bots.ts';
import { without } from '../src/sim/rules.ts';
import { SKIES } from '../src/sim/skies.ts';
import { makeSky } from '../src/sim/sky.ts';
import { keep } from './browser.ts';

const each = Number(process.argv[2] ?? 3);
const fields = SKIES.filter((_, i) => i % each === 0).map((r, i) => makeSky(`s${i}`, r.slice(0, 3)).field);

function fly(): { lamps: number; casual: number } {
  const sum = { lamps: 0, casual: 0 };
  fields.forEach((f, i) => {
    for (let r = 0; r < 4; r++) {
      sum.lamps += BOTS.onlamps.play(f, i * 97 + r).score().home;
      sum.casual += CASUAL.play(f, i * 97 + r).score().home;
    }
  });
  const n = fields.length * 4;
  return { lamps: Number((sum.lamps / n).toFixed(2)), casual: Number((sum.casual / n).toFixed(2)) };
}

const heat = fly();
without.heat = true;
const cold = fly();
console.log(`gliders home, covering lighthouses: ${heat.lamps} with hot lamps, ${cold.lamps} without`);
console.log(`gliders home, careful play on the path: ${heat.casual} with hot lamps, ${cold.casual} without`);
keep('rules', { skies: fields.length, heat, cold });
