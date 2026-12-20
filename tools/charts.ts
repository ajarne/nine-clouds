/** Draws the two figures of EVIDENCE.md from evidence/*.json: static images, light surface. */
import { existsSync, readFileSync } from 'node:fs';
import { launch } from './browser.ts';

const INK = '#191919';
const SOFT = '#666666';
const GRID = '#e6e6e6';
const BLUE = '#257de0';
const GREY = '#a3a3a3';
const font = `font-family="Inter, 'Helvetica Neue', Arial, sans-serif"`;

interface BotRow {
  name: string;
  what: string;
  runs: number;
  home: number;
  p10: number;
  p50: number;
  p90: number;
}
interface Sample {
  session: number;
  heapMB: number;
  nodes: number;
  listeners: number;
  gl: Record<string, number>;
  voices: number;
  /** Megabytes in memory, by kind of browser process. */
  rss: Record<string, number>;
}

const figures: Array<{ out: string; svg: string; w: number; h: number }> = [];

if (existsSync('evidence/bots.json')) {
  const d = JSON.parse(readFileSync('evidence/bots.json', 'utf8')) as { runs: number; skies: number; rows: BotRow[] };
  const label: Record<string, string> = {
    idle: 'Does nothing',
    random: 'Taps at random',
    onsquad: 'Cloud on the squad, steady beat',
    reflex: 'Perfect reflexes, 0.2 s after a glider is lit',
    onlamps: 'Covers lighthouses, perfect timing',
    novice: 'First try',
    casual: 'A few tries in',
    onpath: 'One light at a time, perfect hands',
    reader: 'Looks 4 s ahead for the best cut',
    expert: 'Looks 7 s ahead, steady hands',
    planner: 'Planner, knows the whole sky',
  };
  d.rows.sort((a, b) => a.p50 - b.p50 || a.home - b.home || a.p90 - b.p90);
  const reading = new Set(['reader', 'expert', 'planner']);
  const w = 1240;
  const row = 44;
  const top = 118;
  const left = 400;
  const right = 150;
  const h = top + d.rows.length * row + 62;
  const max = 10500;
  const x = (v: number): number => left + ((w - left - right) * v) / max;
  let s = `<rect width="${w}" height="${h}" fill="#fff"/>`;
  s += `<text x="28" y="42" ${font} font-size="25" font-weight="600" fill="${INK}">Reading the sky is what separates the players</text>`;
  s += `<text x="28" y="72" ${font} font-size="17" fill="${SOFT}">Score by kind of player: median, with the range from the 10th to the 90th percentile. ${d.runs.toLocaleString('en-US')} flights over ${d.skies} skies</text>`;
  s += `<circle cx="36" cy="95" r="6" fill="${BLUE}"/><text x="50" y="100" ${font} font-size="15" fill="${SOFT}">looks for clouds that stop several lights</text>`;
  s += `<circle cx="356" cy="95" r="6" fill="${GREY}"/><text x="370" y="100" ${font} font-size="15" fill="${SOFT}">does not</text>`;
  s += `<text x="${w - 28}" y="100" ${font} font-size="15" fill="${SOFT}" text-anchor="end">Gliders home, mean</text>`;
  const bottom = top + d.rows.length * row;
  for (let v = 0; v <= 10000; v += 1000) {
    s += `<line x1="${x(v)}" y1="${top}" x2="${x(v)}" y2="${bottom}" stroke="${GRID}"/>`;
    s += `<text x="${x(v)}" y="${bottom + 24}" ${font} font-size="14" fill="${SOFT}" text-anchor="middle">${v.toLocaleString('en-US')}</text>`;
  }
  s += `<line x1="${x(9000)}" y1="${top - 8}" x2="${x(9000)}" y2="${bottom}" stroke="${SOFT}" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  s += `<text x="${x(9000)}" y="${bottom + 46}" ${font} font-size="15" font-weight="600" fill="${INK}" text-anchor="middle">Cloud 9 from 9,000</text>`;
  d.rows.forEach((r, i) => {
    const y = top + i * row + row / 2;
    const c = reading.has(r.name) ? BLUE : GREY;
    s += `<text x="${left - 18}" y="${y + 5}" ${font} font-size="16" fill="${INK}" text-anchor="end">${label[r.name] ?? r.name}</text>`;
    if (r.p90 > r.p10) s += `<rect x="${x(r.p10)}" y="${y - 5}" width="${x(r.p90) - x(r.p10)}" height="10" rx="5" fill="${c}" opacity="0.32"/>`;
    s += `<circle cx="${x(r.p50)}" cy="${y}" r="8" fill="${c}" stroke="#fff" stroke-width="2"/>`;
    s += `<text x="${w - 28}" y="${y + 5}" ${font} font-size="16" fill="${INK}" text-anchor="end">${r.home.toFixed(1)}</text>`;
  });
  figures.push({ out: 'evidence/players.png', svg: s, w, h });
}

if (existsSync('evidence/soak.json')) {
  const d = JSON.parse(readFileSync('evidence/soak.json', 'utf8')) as { sessions: number; lostContexts: number; samples: Sample[] };
  const old = JSON.parse(readFileSync('evidence/soak-vertex-buffers.json', 'utf8')) as { samples: Sample[] };
  const rows = d.samples;
  const w = 1240;
  const h = 560;
  const last = rows[rows.length - 1]!.session;
  let s = `<rect width="${w}" height="${h}" fill="#fff"/>`;
  s += `<text x="28" y="42" ${font} font-size="25" font-weight="600" fill="${INK}">Nothing piles up over ${d.sessions} sessions</text>`;
  s += `<text x="28" y="72" ${font} font-size="17" fill="${SOFT}">Measured every ten sessions after a forced garbage collection; ${d.lostContexts} graphics contexts were lost and rebuilt on the way</text>`;
  interface Panel {
    title: string;
    get: (r: Sample) => number;
    digits?: number;
    /** Compare with the build that still had vertex buffers. */
    before?: boolean;
  }
  const panels: Panel[] = [
    { title: 'Script memory, MB', get: (r) => r.heapMB, digits: 1 },
    { title: 'Page elements', get: (r) => r.nodes },
    { title: 'Objects on the graphics card', get: (r) => Object.values(r.gl).reduce((a, b) => a + b, 0) },
    { title: 'Graphics process of the browser, MB', get: (r) => r.rss.GPU ?? 0, before: true },
  ];
  panels.forEach(({ title, get, digits = 0, before }, k) => {
    const px = 28 + (k % 2) * 608;
    const py = 104 + Math.floor(k / 2) * 224;
    const pw = 576;
    const ph = 140;
    const series = [...(before ? [{ list: old.samples.filter((r) => r.session <= last), colour: GREY, note: 'with vertex buffers' }] : []), { list: rows, colour: BLUE, note: before ? 'now' : '' }];
    const top = nice(Math.max(...series.flatMap((q) => q.list.map(get))) * 1.15);
    const X = (n: number): number => px + 56 + ((pw - (before ? 220 : 130)) * n) / last;
    const Y = (v: number): number => py + 30 + ph - (ph * v) / top;
    s += `<text x="${px}" y="${py + 10}" ${font} font-size="16" font-weight="600" fill="${INK}">${title}</text>`;
    for (const v of [0, top / 2, top]) {
      s += `<line x1="${X(0)}" x2="${X(last)}" y1="${Y(v)}" y2="${Y(v)}" stroke="${GRID}"/>`;
      s += `<text x="${X(0) - 10}" y="${Y(v) + 5}" ${font} font-size="13" fill="${SOFT}" text-anchor="end">${top < 10 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')}</text>`;
    }
    const step = last > 120 ? 50 : 10;
    for (let n = 0; n <= last; n += step) s += `<text x="${X(n)}" y="${Y(0) + 20}" ${font} font-size="13" fill="${SOFT}" text-anchor="middle">${n}${n + step > last ? '<tspan> sessions</tspan>' : ''}</text>`;
    for (const { list, colour, note } of series) {
      s += `<path d="${list.map((r, i) => `${i ? 'L' : 'M'}${X(r.session).toFixed(1)} ${Y(get(r)).toFixed(1)}`).join('')}" fill="none" stroke="${colour}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      const e = get(list[list.length - 1]!);
      s += `<circle cx="${X(last)}" cy="${Y(e)}" r="5" fill="${colour}" stroke="#fff" stroke-width="2"/><text x="${X(last) + 12}" y="${Y(e) + 5}" ${font} font-size="15" font-weight="600" fill="${INK}">${e.toFixed(digits)}${note ? `<tspan font-weight="400" font-size="13" fill="${SOFT}">  ${note}</tspan>` : ''}</text>`;
    }
  });
  figures.push({ out: 'evidence/soak.png', svg: s, w, h });
}

function nice(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

const b = await launch();
for (const f of figures) {
  const page = await b.newPage({ viewport: { width: f.w, height: f.h }, deviceScaleFactor: 1.5 });
  await page.setContent(`<body style="margin:0"><svg width="${f.w}" height="${f.h}" viewBox="0 0 ${f.w} ${f.h}" xmlns="http://www.w3.org/2000/svg">${f.svg}</svg></body>`);
  await page.screenshot({ path: f.out });
  await page.close();
  console.log(f.out);
}
await b.close();
