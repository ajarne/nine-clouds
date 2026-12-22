/**
 * Every number that a document may quote, computed from the rules, the table of skies and the files
 * in evidence/. tools/docs.ts writes them into the documents; a test compares them.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as R from '../src/sim/rules.ts';
import { SKIES } from '../src/sim/skies.ts';
import { passFor } from '../src/store/share.ts';
import { qr } from '../src/ui/qr.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const int = (n: number): string => Math.round(n).toLocaleString('en-US');
const dec = (n: number, d = 1): string => n.toFixed(d);
const pct = (share: number): string => `${Math.round(100 * share)}%`;
const middle = (a: number[], p = 0.5): number => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))]!;

interface BotRow {
  name: string;
  runs: number;
  home: number;
  homeDist: number[];
  p10: number;
  p50: number;
  p90: number;
  max: number;
  perCloud: number;
  used: number;
  skyMeans: number[];
}
interface Sample {
  session: number;
  minutes: number;
  heapMB: number;
  nodes: number;
  gl: Record<string, number>;
  rss: Record<string, number>;
  scriptP50: number;
  scriptP99: number;
}

function read<T>(name: string): T | null {
  const f = `${root}evidence/${name}.json`;
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : null;
}

export function facts(): Record<string, string> {
  const out: Record<string, string> = {};
  const set = (key: string, value: string): void => void (out[key] = value);

  set('rule.clouds', WORDS[R.CLOUDS]!);
  set('rule.gliders', WORDS[R.SQUAD]!);
  set('rule.skies', WORDS[R.BOARDS]!);
  set('rule.life', dec(R.CLOUD_LIFE));
  set('rule.ninthLife', dec(R.CLOUD_LIFE_NINTH));
  set('rule.spot', dec(R.SPOT_TIME, 2));
  set('rule.relight', dec(R.RELIGHT_TIME));
  set('rule.heat', pct(R.HEAT_LIFE));
  set('rule.glider', int(2 * R.PTS_SKY + R.PTS_LAND));
  set('rule.full', int(R.PTS_FULL));
  set('rule.double', int(R.PTS_LINING));
  set('rule.triple', int(R.PTS_LINING_3));
  set('rule.kept', int(R.PTS_KEPT));
  set('rule.cloud', int(R.CLOUD_STEP));
  set('rule.cloud9', int(9 * R.CLOUD_STEP));
  set('rule.ticks', int(R.TICK_RATE));
  set('rule.settle', dec(R.SETTLE_TIME));
  set('rule.opening', dec(R.OPENING));

  const par = SKIES.map((s) => s[3]);
  set('skies.count', int(SKIES.length));
  set('skies.half', int(SKIES.length / 2));
  set('skies.parMin', int(Math.min(...par)));
  set('skies.parMax', int(Math.max(...par)));
  set('skies.parMedian', int(middle(par)));
  set('skies.used', WORDS[middle(SKIES.map((s) => s[4]))]!);
  set('skies.usedMost', WORDS[Math.max(...SKIES.map((s) => s[4]))]!);
  const made = read<{ boardsBuilt: number[]; boardsKept: number[]; skiesTried: number }>('skies');
  if (made) {
    set('skies.boards', int(made.boardsBuilt.reduce((a, b) => a + b, 0)));
    set('skies.boardsKept', int(made.boardsKept.reduce((a, b) => a + b, 0)));
    set('skies.tried', int(made.skiesTried));
  }

  const bots = read<{ runs: number; skies: number; planGap: { p50: number }; rows: BotRow[] }>('bots');
  if (bots) {
    set('bots.flights', int(bots.runs));
    set('bots.kinds', WORDS[bots.rows.length] ?? String(bots.rows.length));
    set('bots.gap', dec(bots.planGap.p50));
    for (const r of bots.rows) {
      set(`${r.name}.home`, dec(r.home));
      set(`${r.name}.runs`, int(r.runs));
      set(`${r.name}.none`, pct(r.homeDist[0]! / r.runs));
      set(`${r.name}.some`, pct(1 - r.homeDist[0]! / r.runs));
      set(`${r.name}.all`, pct(r.homeDist[R.SQUAD]! / r.runs));
      set(`${r.name}.median`, int(r.p50));
      set(`${r.name}.p10`, int(r.p10));
      set(`${r.name}.p90`, int(r.p90));
      set(`${r.name}.best`, int(r.max));
      set(`${r.name}.bestCloud`, String(R.cloudReached(r.max)));
      set(`${r.name}.cloud`, String(R.cloudReached(r.p50)));
      set(`${r.name}.perCloud`, dec(r.perCloud));
    }
    const row = (n: string): BotRow => bots.rows.find((r) => r.name === n)!;
    const wins = (a: string, b: string): number => row(a).skyMeans.filter((v, i) => v > row(b).skyMeans[i]!).length;
    set('wins.novice.random', int(wins('novice', 'random')));
    set('wins.reader.onpath', int(wins('reader', 'onpath')));
    set('wins.planner.reader', int(wins('planner', 'reader')));
  }

  const rules = read<{ skies: number; heat: { lamps: number; casual: number }; cold: { lamps: number; casual: number } }>('rules');
  if (rules) {
    set('heat.lamps', dec(rules.heat.lamps));
    set('cold.lamps', dec(rules.cold.lamps));
    set('cold.casual', dec(rules.cold.casual));
    set('rules.skies', int(rules.skies));
  }

  const pace = read<{
    skies: number;
    openings: Array<{ opening: number; wait: number; novice: number; casual: number; firstLight: number }>;
    mark: { skies: number; wrong: number; wrongAtFirst: number; beside: number; anywhere: number; shownAfter: number; secondsToLight: number };
    seconds: Record<string, number>;
    longest: { plain: number; now: number };
    worlds: Array<{ speed: number; novice: number; casual: number; reader: number }>;
  }>('pace');
  if (pace) {
    for (const [key, o] of [['whole', 99], ['now', R.OPENING], ['two', 2], ['short', 1.5], ['least', 1.2]] as const) {
      const r = pace.openings.find((x) => x.opening === o);
      if (!r) continue;
      set(`opening.${key}.wait`, dec(r.wait));
      set(`opening.${key}.novice`, dec(r.novice));
      set(`opening.${key}.casual`, dec(r.casual));
      set(`opening.${key}.hit`, pct(r.firstLight));
    }
    set('mark.wrong', int(pace.mark.wrong));
    set('mark.before', int(pace.mark.wrongAtFirst));
    set('mark.beside', pct(pace.mark.beside));
    set('mark.anywhere', pct(pace.mark.anywhere));
    set('mark.after', dec(pace.mark.shownAfter));
    set('mark.window', dec(pace.mark.secondsToLight));
    for (const [k, v] of Object.entries(pace.seconds)) set(`seconds.${k}`, k === 'total' ? int(v) : dec(v));
    set('wait.before', dec(pace.longest.plain));
    set('wait.now', dec(pace.longest.now));
    for (const w of pace.worlds) {
      const k = Math.round(w.speed * 100);
      set(`world${k}.novice`, dec(w.novice));
      set(`world${k}.casual`, dec(w.casual));
      set(`world${k}.reader`, dec(w.reader));
    }
    set('pace.skies', int(pace.skies));
  }

  const soak = read<{ sessions: number; lostContexts: number; errors: string[]; samples: Sample[] }>('soak');
  if (soak) {
    const a = soak.samples.find((s) => s.session >= 10)!;
    const z = soak.samples[soak.samples.length - 1]!;
    const gl = (s: Sample): number => Object.values(s.gl).reduce((x, y) => x + y, 0);
    set('soak.sessions', int(soak.sessions));
    set('soak.minutes', int(z.minutes));
    set('soak.lost', int(soak.lostContexts));
    set('soak.errors', int(soak.errors.length));
    for (const [key, s] of [['from', a], ['to', z]] as const) {
      set(`soak.${key}.session`, int(s.session));
      set(`soak.${key}.heap`, dec(s.heapMB));
      set(`soak.${key}.nodes`, int(s.nodes));
      set(`soak.${key}.gl`, int(gl(s)));
      set(`soak.${key}.page`, int(s.rss.renderer ?? 0));
      set(`soak.${key}.gpu`, int(s.rss.GPU ?? 0));
      set(`soak.${key}.script`, dec(s.scriptP50));
      set(`soak.${key}.scriptWorst`, dec(s.scriptP99));
    }
  }
  const leak = read<{ buffer: number; texture: number; game: number }>('leak');
  if (leak) {
    set('leak.buffer', dec(leak.buffer));
    set('leak.texture', leak.texture ? dec(leak.texture) : 'none');
    set('leak.game', leak.game ? dec(leak.game) : 'none');
  }
  const latency = read<{ taps: number; delayMs: { p50: number; p95: number; max: number }; scriptMs: { p50: number; p99: number } }>('latency');
  if (latency) {
    set('latency.taps', int(latency.taps));
    set('latency.median', int(latency.delayMs.p50));
    set('latency.p95', int(latency.delayMs.p95));
    set('latency.max', int(latency.delayMs.max));
    set('script.median', dec(latency.scriptMs.p50));
    set('script.p99', dec(latency.scriptMs.p99));
  }
  const levels = read<{ ms: number[] }>('levels');
  if (levels) levels.ms.forEach((ms, q) => set(`level${q}.share`, pct(ms / levels.ms[4]!)));
  const engines = read<{ flights: number; same: number }>('engines');
  if (engines) {
    set('engines.flights', int(engines.flights));
    set('engines.same', int(engines.same));
  }
  const crash = read<{ rounds: number; kept: number; restored: number; expected: number }>('crash');
  if (crash) {
    set('crash.rounds', int(crash.rounds));
    set('crash.kept', int(crash.kept));
    set('crash.restored', int(crash.restored));
  }
  const offline = read<{ behindSeconds: number; requests: number }>('offline');
  if (offline) {
    set('offline.behind', dec(offline.behindSeconds));
    set('offline.requests', offline.requests ? int(offline.requests) : 'no');
  }
  const browsers = read<Record<string, { version: string; errors: string[] }>>('browsers');
  for (const [name, b] of Object.entries(browsers ?? {})) {
    set(`${name}.version`, b.version.split('.').slice(0, name === 'webkit' ? 2 : 1).join('.'));
    set(`${name}.errors`, b.errors.length ? int(b.errors.length) : 'no');
  }
  const eye = read<{ home: number; clouds: number; doubles: number; triples: number; score: number; autopilot: number }>('by-eye');
  if (eye) {
    set('eye.home', WORDS[eye.home]!);
    set('eye.clouds', WORDS[eye.clouds]!);
    set('eye.doubles', WORDS[eye.doubles]!);
    set('eye.triples', WORDS[eye.triples]!);
    set('eye.score', int(eye.score));
    set('eye.autopilot', int(eye.autopilot));
  }
  const handoff = read<{ sessions: number; lostContexts: number; errors: string[] }>('soak-metal');
  if (handoff) {
    set('handoff.sessions', int(handoff.sessions));
    set('handoff.resets', int(handoff.lostContexts));
    set('handoff.errors', int(handoff.errors.length));
  }
  const camera = read<{ rows: Array<{ hand: string; pictures: number; ours: number; other: number; wrong: number; ms: number }> }>('camera');
  if (camera) {
    set('camera.count', int(camera.rows[0]!.pictures));
    for (const r of camera.rows) {
      set(`camera.${r.hand}`, `${dec((100 * r.ours) / r.pictures)}%`);
      set(`camera.${r.hand}Other`, `${dec((100 * r.other) / r.pictures)}%`);
    }
    set('camera.wrong', int(camera.rows.reduce((n, r) => n + r.wrong, 0)));
    set('camera.ms', int(Math.max(...camera.rows.map((r) => r.ms))));
  }
  /* A pass with a name of ten letters and nine clouds. */
  set('pass.modules', int(qr(passFor({ sky: 100, name: 'Paper Kite', taps: Array.from({ length: R.CLOUDS }, (_, i) => ({ tick: 400 + i * 600, x: 300 + i * 500, y: 400 })) })).length));
  const hardware = read<{ browser: string; frames: number; medianMs: number; p95Ms: number; maxMs: number; seconds: number; score: number; rival: number }>('hardware');
  if (hardware) {
    set('hardware.chrome', hardware.browser.split('.')[0]!);
    set('hardware.frames', int(hardware.frames));
    set('hardware.median', dec(hardware.medianMs));
    set('hardware.p95', dec(hardware.p95Ms));
    set('hardware.worst', dec(hardware.maxMs));
    set('hardware.seconds', dec(hardware.seconds));
    set('hardware.score', int(hardware.score));
    set('hardware.rival', int(hardware.rival));
  }
  const file = `${root}booth/nine-clouds.html`;
  if (existsSync(file)) set('file.kB', int(Math.round(statSync(file).size / 1000)));
  return out;
}
