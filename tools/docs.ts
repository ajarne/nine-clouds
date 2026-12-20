/**
 * Writes the numbers into the documents.
 *
 *   node tools/docs.ts            brings every number up to date and lists what is still open
 *   node tools/docs.ts --facts    prints all facts that can be quoted
 *
 * A number that comes from a measurement is followed by a comment that names its source, for
 * example 1.8 and then <!--=novice.home-->. Never type such a number by hand: tests/docs.test.ts
 * fails when one is stale.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { facts } from './facts.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
export const DOCS = ['', 'docs/', 'docs/tasks/', 'docs/webstorm/', 'evidence/rehearsal/'].flatMap((dir) => readdirSync(root + dir).filter((f) => f.endsWith('.md')).map((f) => dir + f));
const MARK = /([\d.,]*\d%?|[A-Za-z]+)<!--=([\w.]+)-->/g;

/** A word at the beginning of a sentence keeps its capital. */
const like = (old: string, now: string): string => (/^[A-Z]/.test(old) ? now[0]!.toUpperCase() + now.slice(1) : now);

export interface Stale {
  doc: string;
  key: string;
  says: string;
  is: string | undefined;
}

/** Every quoted number that no longer is what the evidence says. */
export function stale(doc: string, known = facts()): Stale[] {
  const out: Stale[] = [];
  for (const m of readFileSync(root + doc, 'utf8').matchAll(MARK)) {
    const fact = known[m[2]!];
    const is = fact && like(m[1]!, fact);
    if (is !== m[1]) out.push({ doc, key: m[2]!, says: m[1]!, is });
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const known = facts();
  if (process.argv.includes('--facts')) {
    for (const [k, v] of Object.entries(known)) console.log(k.padEnd(24), v);
    process.exit();
  }
  for (const doc of DOCS) {
    const before = readFileSync(root + doc, 'utf8');
    const after = before.replace(MARK, (all, old: string, key: string) => {
      const fact = known[key];
      const now = fact && like(old, fact);
      if (!now) {
        console.log(`${doc}: there is no fact called ${key}`);
        process.exitCode = 1;
        return all;
      }
      if (now !== old) console.log(`${doc}: ${key} ${old} -> ${now}`);
      return `${now}<!--=${key}-->`;
    });
    if (after !== before) writeFileSync(root + doc, after);
    for (const m of after.matchAll(/<!--\s*(TODO[\s\S]*?)-->/g)) console.log(`${doc}: ${m[1]!.replace(/\s+/g, ' ').trim()}`);
  }
}
