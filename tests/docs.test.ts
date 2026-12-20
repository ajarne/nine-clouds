import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DOCS, stale } from '../tools/docs.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const text = (doc: string): string => readFileSync(root + doc, 'utf8');
/** What a reader sees: without comments. */
const seen = (doc: string): string => text(doc).replace(/<!--[\s\S]*?-->/g, '');

test('every quoted number is what the evidence says', () => {
  assert.deepEqual(DOCS.flatMap((d) => stale(d)), []);
});

test('no link and no picture leads nowhere', () => {
  const dead: string[] = [];
  for (const d of DOCS) {
    for (const m of seen(d).matchAll(/\]\(([^)\s]+)\)/g)) {
      const to = m[1]!.split('#')[0]!;
      if (!to || /^https?:/.test(to)) continue;
      if (!existsSync(join(root, dirname(d), to))) dead.push(`${d}: ${to}`);
    }
  }
  assert.deepEqual(dead, []);
});

test('every command in the documents exists', () => {
  const scripts = (JSON.parse(text('package.json')) as { scripts: Record<string, string> }).scripts;
  const wrong: string[] = [];
  for (const d of DOCS) {
    for (const m of seen(d).matchAll(/node (tools\/[\w-]+\.ts)/g)) if (!existsSync(root + m[1]!)) wrong.push(`${d}: ${m[1]}`);
    for (const m of seen(d).matchAll(/npm (?:run ([\w:-]+)|(test))\b/g)) if (!scripts[m[1] ?? m[2]!]) wrong.push(`${d}: npm ${m[0]}`);
  }
  assert.deepEqual(wrong, []);
});

test('no heading stands over nothing, and nobody is called he', () => {
  for (const d of DOCS) {
    const t = seen(d);
    const lines = t.split('\n').filter((l) => l.trim());
    lines.forEach((l, i) => {
      const level = /^(#+) /.exec(l)?.[1]!.length;
      const next = /^(#+) /.exec(lines[i + 1] ?? '# ')?.[1]!.length;
      assert.ok(!level || !next || next > level, `${d}: nothing under "${l}"`);
    });
    assert.doesNotMatch(t, /\b(he|him|his|she|her)\b/i, d);
  }
});

test('the offline build carries both font licences and the game licence', () => {
  const booth = text('booth/nine-clouds.html').replaceAll('\r\n', '\n');
  for (const licence of ['LICENSE', 'public/licences/OFL-BagelFatOne.txt', 'public/licences/OFL-Kodchasan.txt']) {
    assert.ok(booth.includes(text(licence).replaceAll('\r\n', '\n').trim()), `missing ${licence}`);
  }
});
