import { CLOUDS, cloudReached, SQUAD } from '../sim/rules.ts';
import type { Arrival } from '../store/arrivals.ts';
import type { Flight, Settings } from '../store/store.ts';
import { isClean, NAME_MAX, tidy } from '../store/names.ts';
import { cloudIcon, gliderIcon, ICON_BACK, ICON_DICE } from './icons.ts';
import type { Slip } from './desk.ts';
import { Race } from './race.ts';
import { qrSvg } from './qr.ts';

export type Screen = 'title' | 'play' | 'result' | 'ranks' | 'none';

export interface ResultView {
  cloud: number;
  total: number;
  lines: Array<[string, string]>;
  coach: string;
  /** A number to work on, for those who fly again. */
  stat: string;
  prize: string;
  /** Small print under the name, e.g. the place this flight would take. */
  note: string;
  name: string;
  replay: boolean;
}

export interface RankRow {
  place: number;
  name: string;
  cloud: number;
  score: number;
  me: boolean;
  /** The autopilot's line: a mark to beat, not a competitor. */
  par?: boolean;
  /** Marked by the booth crew as the one to beat. */
  pin?: boolean;
  /** Flown on a phone in the queue. */
  phone?: boolean;
}

/** The code beside the ranking. Which one depends on where the game runs. */
export interface Take {
  /** Booth: scan it and take the flight home. Phone: a friend scans it. Pass: hold it up to the camera at the booth. */
  kind: 'booth' | 'phone' | 'pass';
  code: string;
  /** For a pass: a better flight than the last one, that is shown instead. */
  best?: string;
}

export interface Handlers {
  save(name: string): void;
  again(): void;
  done(): void;
  challenge(): void;
  send(): void;
  watch(): void;
  switchClip(after: boolean): void;
  closeClip(): void;
  reroll(): string;
  poke(): void;
  crew(action: string): void;
}

const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

function el<T extends HTMLElement>(root: ParentNode, sel: string): T {
  const e = root.querySelector<T>(sel);
  if (!e) throw new Error(`missing ${sel}`);
  return e;
}

const num = (n: number): string => n.toLocaleString('en-US');

/** Everything that is text. Built once; later changes only touch existing nodes. */
export class Ui {
  readonly race: Race;
  private readonly root: HTMLElement;
  private readonly h: Handlers;
  private readonly pops: HTMLElement[] = [];
  private popAt = 0;
  private readonly stock: Element[];
  private readonly squad: Element[];
  private readonly pointsEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly hereEl: HTMLElement;
  private shownPoints = -1;
  private shownUsed = -1;
  private shownHint = '';
  private name = '';
  private typed = '';
  /** Things to do a little later, on the game's clock rather than the wall clock. */
  private queue: Array<{ at: number; fn: () => void }> = [];
  private clock = 0;
  screen: Screen = 'none';
  keysOpen = false;
  crewOpen = false;

  constructor(root: HTMLElement, h: Handlers) {
    this.root = root;
    this.h = h;
    root.innerHTML = `
      <div class="hud off">
        <div class="squad">${Array.from({ length: SQUAD }, () => gliderIcon()).join('')}</div>
        <div class="stock">${Array.from({ length: CLOUDS }, (_, i) => cloudIcon(i === CLOUDS - 1 ? 'ninth' : '')).join('')}</div>
        <div class="points">0</div>
        <p class="race"></p>
      </div>
      <div class="pops">${'<div class="pop"></div>'.repeat(10)}</div>
      <div class="banner sky-text"><b></b><span></span></div>
      <div class="here off"><b>Tap here</b></div>
      <div class="hint sky-text off" role="status"></div>
      <section class="title off">
        <p class="say"></p>
        <p class="call">Tap anywhere to fly</p>
        <div class="small">
          <p class="today"></p>
          <p>Fan-made for the Cloud9 x JetBrains hackathon.<br />Not an official game of either.</p>
        </div>
      </section>
      <section class="result off">
        <p class="reached">You reached</p>
        <h1></h1>
        <div class="ladder">${Array.from({ length: CLOUDS }, () => cloudIcon()).join('')}</div>
        <p class="total"><b>0</b><span></span></p>
        <dl class="sheet"></dl>
        <div class="advice">
          <p class="coach"></p>
          <p class="stat"></p>
          <button type="button" class="watch paper">Replay tip</button>
        </div>
        <p class="prize"></p>
        <div class="sign">
          <label class="ask">Your callsign, tap it to change</label>
          <button class="paper tag" type="button" aria-label="Change callsign"><span></span>${ICON_DICE}</button>
          <button class="paper cyan save" type="button">Save flight</button>
          <p class="note"></p>
        </div>
      </section>
      <section class="clip off sky-text">
        <div class="clip-head">
          <div>
            <h2></h2>
            <p class="clip-score"></p>
          </div>
          <button type="button" class="paper back">Back to score</button>
        </div>
        <div class="switch">
          <button type="button" class="before" aria-pressed="true">Your flight</button>
          <button type="button" class="after" aria-pressed="false">Coach</button>
          <span class="timebar"></span>
        </div>
      </section>
      <section class="ranks off">
        <h1>Today</h1>
        <p class="empty">Nobody has flown this sky yet.</p>
        <ol class="list"></ol>
        <div class="acts">
          <button class="paper cyan again" type="button">Fly again</button>
          <button class="paper challenge" type="button">Challenge a friend</button>
          <button class="paper send" type="button">Send to a friend</button>
          <button class="quiet done" type="button">Next pilot</button>
        </div>
        <p class="call">Tap anywhere to fly</p>
        <aside class="take"></aside>
      </section>
      <section class="keys off" aria-label="Keyboard">
        <div class="typed"></div>
        <p class="why"></p>
        ${ROWS.map(
          (r, i) =>
            `<div class="row">${[...r].map((c) => `<button class="key" type="button" data-k="${c}">${c}</button>`).join('')}${
              i === 2 ? `<button class="key" type="button" data-k="back" aria-label="Delete">${ICON_BACK}</button>` : ''
            }</div>`,
        ).join('')}
        <div class="row">
          <button class="key wide" type="button" data-k="dice">${ICON_DICE} Pick one for me</button>
          <button class="key space" type="button" data-k=" " aria-label="Space"></button>
          <button class="paper cyan" type="button" data-k="ok">Save flight</button>
        </div>
      </section>
      <section class="crew off" aria-label="Booth settings"><div class="panel"></div></section>`;

    root.querySelectorAll<HTMLElement>('.pop').forEach((p) => this.pops.push(p));
    this.race = new Race(el(root, '.hud .race'));
    this.stock = [...root.querySelectorAll('.stock svg')];
    this.squad = [...root.querySelectorAll('.squad svg')];
    this.pointsEl = el(root, '.points');
    this.hintEl = el(root, '.hint');
    this.hereEl = el(root, '.here');

    el(root, '.save').addEventListener('click', () => this.h.save(this.name));
    el(root, '.tag').addEventListener('click', () => this.openKeys());
    el(root, '.again').addEventListener('click', () => this.h.again());
    el(root, '.challenge').addEventListener('click', () => this.h.challenge());
    el(root, '.send').addEventListener('click', () => this.h.send());
    el(root, '.watch').addEventListener('click', () => this.h.watch());
    el(root, '.before').addEventListener('click', () => this.h.switchClip(false));
    el(root, '.after').addEventListener('click', () => this.h.switchClip(true));
    el(root, '.back').addEventListener('click', () => this.h.closeClip());
    el(root, '.done').addEventListener('click', () => this.h.done());
    el(root, '.keys').addEventListener('pointerdown', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-k]');
      if (b) {
        e.preventDefault();
        this.key(b.dataset.k!);
      }
    });
    el(root, '.crew').addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-do]');
      if (b) this.h.crew(b.dataset.do!);
    });
    addEventListener('keydown', (e) => {
      if (!this.keysOpen) return;
      if (e.key === 'Enter') this.key('ok');
      else if (e.key === 'Backspace') this.key('back');
      else if (e.key === 'Escape') this.closeKeys();
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) this.key(e.key);
      else return;
      e.preventDefault();
    });
  }

  show(s: Screen): void {
    this.screen = s;
    const on = (sel: string, v: boolean): void => {
      const target = el(this.root, sel);
      target.classList.toggle('off', !v);
      target.inert = !v;
    };
    on('.clip', false);
    on('.title', s === 'title');
    on('.hud', s === 'play');
    on('.result', s === 'result');
    on('.ranks', s === 'ranks');
    if (s !== 'play') {
      this.hint('');
      this.here(null);
    }
    if (s !== 'result') this.closeKeys();
    this.queue.length = 0;
  }

  private later(ms: number, fn: () => void): void {
    this.queue.push({ at: this.clock + ms / 1000, fn });
  }

  tick(dt: number): void {
    this.clock += dt;
    while (this.queue.some((q) => q.at <= this.clock)) {
      const due = this.queue.filter((q) => q.at <= this.clock).sort((a, b) => a.at - b.at);
      this.queue = this.queue.filter((q) => q.at > this.clock);
      for (const q of due) q.fn();
    }
  }

  today(html: string): void {
    el(this.root, '.today').innerHTML = html;
  }

  /** One short line under the demo flight; empty = nothing to say. */
  say(text: string): void {
    const c = el(this.root, '.say');
    if (text && c.textContent !== text) c.textContent = text;
    c.classList.toggle('off', !text);
  }

  /* Head-up display */

  hud(used: number, status: ArrayLike<number>, points: number): void {
    if (used !== this.shownUsed) {
      this.stock.forEach((s, i) => {
        const was = s.classList.contains('used');
        s.classList.toggle('used', i < used);
        s.classList.toggle('go', i < used && !was && i === used - 1);
        s.classList.toggle('next', i === used);
      });
      this.shownUsed = used;
    }
    for (let i = 0; i < SQUAD; i++) {
      this.squad[i]!.classList.toggle('lost', status[i] === 1);
      this.squad[i]!.classList.toggle('home', status[i] === 2);
    }
    if (points !== this.shownPoints) {
      this.pointsEl.textContent = num(points);
      this.shownPoints = points;
    }
  }

  hint(text: string): void {
    if (text === this.shownHint) return;
    this.shownHint = text;
    if (text) this.hintEl.textContent = text;
    this.hintEl.classList.toggle('off', !text);
  }

  /** Words at the ring that shows a newcomer where to tap. Below it if there is no room above. */
  here(at: { x: number; y: number; r: number } | null): void {
    const e = this.hereEl;
    e.classList.toggle('off', !at);
    if (!at) return;
    const up = at.y - at.r > innerHeight * 0.2;
    e.style.transform = `translate(${at.x.toFixed(1)}px, ${(up ? at.y - at.r : at.y + at.r).toFixed(1)}px) translate(-50%, ${up ? '-112%' : '12%'})`;
  }

  /** A message that rises from a point and fades. Returns a handle for unpop(). */
  pop(x: number, y: number, title: string, sub = '', gold = false): number {
    const id = this.popAt++;
    const p = this.pops[id % this.pops.length]!;
    p.className = gold ? 'pop gold' : 'pop';
    p.textContent = '';
    const b = document.createElement('b');
    b.textContent = title;
    p.append(b, sub);
    const px = Math.max(innerWidth * 0.13, Math.min(innerWidth * 0.87, x));
    const at = (dy: number, s: number): string => `translate(${px}px, ${y + dy}px) translate(-50%, -50%) scale(${s})`;
    for (const a of p.getAnimations()) a.cancel();
    const u = Math.min(innerWidth / 1600, innerHeight / 900);
    p.animate(
      [
        { transform: at(10 * u, 0.6), opacity: 0 },
        { transform: at(0, 1.08), opacity: 1, offset: 0.12 },
        { transform: at(-6 * u, 1), opacity: 1, offset: 0.25 },
        { transform: at(-30 * u, 1), opacity: 1, offset: 0.72 },
        { transform: at(-54 * u, 1), opacity: 0 },
      ],
      { duration: 1500, easing: 'ease-out' },
    );
    return id;
  }

  /** Takes a message back, unless its place is already used by a newer one. */
  unpop(id: number): void {
    if (id < 0 || this.popAt - id > this.pops.length) return;
    for (const a of this.pops[id % this.pops.length]!.getAnimations()) a.cancel();
  }

  /** Name of the sky that opens up, and how many lights are in it. */
  banner(title: string, sub: string): void {
    const b = el(this.root, '.banner');
    el(b, 'b').textContent = title;
    el(b, 'span').textContent = sub;
    for (const a of b.getAnimations()) a.cancel();
    b.animate([{ opacity: 0 }, { opacity: 1, offset: 0.14 }, { opacity: 1, offset: 0.74 }, { opacity: 0 }], { duration: 2600, easing: 'ease-in-out' });
  }

  /* Result */

  result(v: ResultView, onStep: (kind: 'line' | 'rung' | 'end', i: number) => void): void {
    const r = el(this.root, '.result');
    el(r, 'h1').textContent = `Cloud ${v.cloud}`;
    const total = el(r, '.total b');
    const rest = el(r, '.total span');
    total.textContent = '0';
    rest.textContent = '';
    el(r, '.coach').textContent = v.coach;
    el(r, '.watch').hidden = !v.replay;
    el(r, '.stat').textContent = v.stat;
    el(r, '.stat').style.display = v.stat ? '' : 'none';
    el(r, '.prize').textContent = v.prize;
    el(r, '.prize').style.display = v.prize ? '' : 'none';
    const sheet = el(r, '.sheet');
    sheet.textContent = '';
    for (const [a, b] of v.lines) {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = a;
      dd.textContent = b;
      sheet.append(dt, dd);
    }
    const rungs = [...r.querySelectorAll('.ladder svg')];
    rungs.forEach((c) => c.classList.remove('on'));
    this.setName(v.name);
    el(r, '.note').textContent = v.note;
    this.show('result');
    const t0 = 260;
    v.lines.forEach((_, i) =>
      this.later(t0 + i * 150, () => {
        sheet.children[i * 2]?.classList.add('in');
        sheet.children[i * 2 + 1]?.classList.add('in');
        onStep('line', i);
      }),
    );
    for (let i = 0; i < v.cloud; i++) {
      this.later(t0 + 200 + i * 130, () => {
        rungs[i]!.classList.add('on');
        onStep('rung', i);
      });
    }
    const steps = 18;
    for (let i = 1; i <= steps; i++) {
      this.later(t0 + (i * (200 + v.cloud * 130)) / steps, () => {
        total.textContent = num(Math.round((v.total * i) / steps));
      });
    }
    this.later(t0 + 260 + v.cloud * 130, () => {
      total.textContent = num(v.total);
      rest.textContent = v.cloud < 9 ? `${num((v.cloud + 1) * 1000 - v.total)} more for Cloud ${v.cloud + 1}` : 'There is nothing above this one';
      onStep('end', 0);
    });
  }

  clip(after: boolean, action: string, total: number, home: number): void {
    const c = el(this.root, '.clip');
    el(this.root, '.result').inert = true;
    el(this.root, '.result').classList.add('off');
    c.inert = false;
    c.classList.remove('off');
    el(c, '.before').setAttribute('aria-pressed', String(!after));
    el(c, '.after').setAttribute('aria-pressed', String(after));
    el(c, 'h2').textContent = after ? action : 'Your flight';
    el(c, '.clip-score').textContent = `Final · ${home} home · ${num(total)} points`;
  }

  clipTime(fraction: number): void {
    el(this.root, '.timebar').style.transform = `scaleX(${fraction})`;
  }

  closeClip(): void {
    el(this.root, '.clip').inert = true;
    el(this.root, '.clip').classList.add('off');
    el(this.root, '.result').inert = false;
    el(this.root, '.result').classList.remove('off');
  }

  private setName(n: string): void {
    this.name = n;
    el(this.root, '.tag span').textContent = n;
  }

  openKeys(): void {
    this.keysOpen = true;
    this.typed = '';
    this.drawTyped();
    el(this.root, '.keys').inert = false;
    el(this.root, '.keys').classList.remove('off');
    el(this.root, '.result').classList.add('behind');
    this.h.poke();
  }

  closeKeys(): void {
    this.keysOpen = false;
    el(this.root, '.keys').inert = true;
    el(this.root, '.keys').classList.add('off');
    el(this.root, '.result').classList.remove('behind');
  }

  private drawTyped(why = ''): void {
    const t = el(this.root, '.typed');
    t.textContent = this.typed || 'Your callsign';
    t.classList.toggle('blank', !this.typed);
    el(this.root, '.why').textContent = why;
  }

  private key(k: string): void {
    this.h.poke();
    if (k === 'ok') {
      const n = this.typed.trim() || this.name;
      if (!isClean(n)) {
        this.drawTyped('Not on this board. Try another one.');
        return;
      }
      this.setName(n);
      this.closeKeys();
      this.h.save(n);
      return;
    }
    if (k === 'dice') {
      this.typed = this.h.reroll();
    } else if (k === 'back') {
      this.typed = this.typed.slice(0, -1);
    } else if (this.typed.length < NAME_MAX) {
      /* First letter of every word is a capital, the rest is not. */
      const up = this.typed === '' || this.typed.endsWith(' ');
      this.typed = tidy(this.typed + (up ? k.toUpperCase() : k.toLowerCase()));
    }
    this.drawTyped();
  }

  /* Rankings */

  ranks(title: string, rows: RankRow[], acts: boolean, take: Take | null = null): void {
    const r = el(this.root, '.ranks');
    el(r, '.take').innerHTML = take ? takeCard(take.code, ...TAKE[take.kind]) : '';
    if (take?.best) el(r, '.take p').lastChild!.textContent = `This is your best flight, ${take.best} points. Hold it up to the camera at the booth, and you are on the board.`;
    r.classList.toggle('pass', take?.kind === 'pass');
    el(r, '.challenge').hidden = take?.kind === 'pass';
    el(r, '.done').hidden = !!take && take.kind !== 'booth';
    el(r, '.send').hidden = !take || take.kind === 'booth';
    this.sent('Send to a friend');
    el(r, 'h1').textContent = title;
    const list = el(r, '.list');
    list.textContent = '';
    let last = 0;
    for (const row of rows) {
      if (!row.par) {
        if (row.place > last + 1) {
          const g = document.createElement('li');
          g.className = 'gap';
          list.append(g);
        }
        last = row.place;
      }
      list.append(rankItem(row));
    }
    el(r, '.empty').style.display = last ? 'none' : '';
    el(r, '.acts').style.display = acts ? '' : 'none';
    el(r, '.call').style.display = acts ? 'none' : '';
    this.show('ranks');
  }

  sent(label: string): void {
    el(this.root, '.send').textContent = label;
  }

  /* Booth crew */

  crew(open: boolean, s: Settings, info: { sky: string; flights: number; home: number; last: string; pinned: string; address: string; camera: string; board: Array<{ id: string; name: string }> }): void {
    this.crewOpen = open;
    const c = el(this.root, '.crew');
    c.inert = !open;
    c.classList.toggle('off', !open);
    if (!open) return;
    const btn = (act: string, label: string, on = false, cls = ''): string =>
      `<button type="button" data-do="${act}" class="${on ? 'on' : ''} ${cls}">${label}</button>`;
    el(c, '.panel').innerHTML = `
      <div class="head"><h2>Booth settings</h2><button class="paper" type="button" data-do="close">Back to the sky</button></div>
      <div class="line"><div>Sky: ${info.sky}<small>Everybody who flies the same sky is on the same board.</small></div>
        <div class="set">${btn('sky:today', 'Sky of the day', !s.sky)}${btn('sky:next', 'New sky', !!s.sky)}</div></div>
      <div class="line"><div>Second screen<small>Drag the board over there, then double-click it or press F.</small></div><div class="set">${btn('screen', 'Open the board')}${btn('full', 'This one full screen')}</div></div>
      <div class="line"><div>Sound</div><div class="set">${[0, 0.4, 0.8, 1].map((v) => btn(`sound:${v}`, v === 0 ? 'Off' : `${v * 100}%`, s.sound === v)).join('')}</div></div>
      <div class="line"><div>Prize from cloud<small>From there on the result sends the pilot to you.</small></div>
        <div class="set">${[0, 5, 6, 7, 8, 9].map((v) => btn(`prize:${v}`, v ? String(v) : 'Off', s.prizeFrom === v)).join('')}</div></div>
      <div class="line"><div>Last flight: <span class="lastname"></span><small class="pinname"></small></div>
        <div class="set">${btn('pin', 'Make it the one to beat')}</div></div>
      <div class="line all"><div>Take a name off the board: tap it twice</div><div class="set names"></div></div>
      <div class="line"><div>Phones from the queue<small class="queue"></small></div>
        <div class="set">${btn('camera:', 'Off', !s.camera)}${btn('camera:on', 'Camera', !!s.camera)}${s.camera ? btn('lens', 'Other camera') : ''}</div></div>
      <div class="line"><div>${num(info.flights)} ${info.flights === 1 ? 'flight' : 'flights'}, ${num(info.home)} ${info.home === 1 ? 'glider' : 'gliders'} home<small>Stored on this computer only.</small></div>
        <div class="set">${btn('csv', 'Save as CSV')}${btn('wipe', 'Clear board', false, 'danger')}</div></div>`;
    el(c, '.queue').textContent = s.camera ? info.camera || 'The camera is on the board.' : `Whoever waits scans a code, flies the same sky and shows the flight to a camera. Codes lead to ${info.address.replace(/^https?:\/\//, '')}`;
    /* Names come from visitors, so they are only ever put in as text. */
    const names = el(c, '.names');
    for (const f of info.board) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.do = `drop:${f.id}`;
      b.textContent = f.name;
      names.append(b);
    }
    if (!info.board.length) names.textContent = 'Nobody is on it yet';
    el(c, '.lastname').textContent = info.last || 'none yet';
    el(c, '.pinname').textContent = info.pinned ? `To beat: ${info.pinned}. Their flight runs on the second screen.` : 'A guest flew? Let everybody else chase them.';
  }

  crewArm(action: string, label: string): void {
    const b = [...this.root.querySelectorAll<HTMLElement>('.crew [data-do]')].find((e) => e.dataset.do === action);
    if (b) {
      b.textContent = label;
      b.classList.add('on');
    }
  }
}

const TAKE: Record<Take['kind'], [string, string]> = {
  booth: ['Take it home', 'The same sky on your phone, with your score to beat. Send it to a friend.'],
  phone: ['Pass it on', 'A friend scans this and flies the same sky, with your score to beat.'],
  pass: ['Show it at the booth', 'Hold this up to the camera. The booth flies it again, and you are on the board.'],
};

/** What the big screen answers to a phone in front of the camera. */
export function slipFor(a: Arrival | null, next = ''): Slip {
  if (!a) return { title: 'That is not a flight', text: 'Scan the code on the left first.', done: false };
  if (a.kind === 'elsewhere') return { title: 'That was another sky', text: 'Scan the code on the left. This one counts here.', done: false };
  if (a.kind === 'blank') return { title: 'Nothing flown yet', text: 'Scan the code on the left with your phone.', done: false };
  const { name, score, home } = a.flight;
  if (a.kind === 'known') return { title: 'Already on the board', text: `${name} is ${ordinal(a.place)} today.`, done: true };
  return { title: `${name} is ${ordinal(a.place)} today`, text: `Cloud ${cloudReached(score)}, ${home} of ${SQUAD} gliders home. ${next}`.trim(), done: true };
}

/** A slip of paper with a code to scan. The words are ours, never a pilot's. */
export function takeCard(link: string, title: string, text: string): string {
  return `${qrSvg(link)}<p><b>${title}</b>${text}</p>`;
}

export function rankItem(row: RankRow): HTMLLIElement {
  const li = document.createElement('li');
  if (row.me) li.className = 'me';
  if (row.par) li.className = 'par';
  if (row.pin) li.classList.add('pin');
  if (row.phone) li.classList.add('phone');
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = row.par ? '' : String(row.place);
  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = row.name;
  const at = document.createElement('span');
  at.className = 'at';
  at.innerHTML = cloudIcon();
  at.append(String(row.cloud));
  const pts = document.createElement('span');
  pts.className = 'pts';
  pts.textContent = num(row.score);
  li.append(n, who, at, pts);
  return li;
}

export function ordinal(n: number): string {
  const t = n % 100;
  const s = t > 10 && t < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}

export function rowsFor(top: Flight[], me: Flight | null, place: number, par: number, pin: string, cloudOf: (score: number) => number): RankRow[] {
  const rows: RankRow[] = top.map((f, i) => ({ place: i + 1, name: f.name, cloud: cloudOf(f.score), score: f.score, me: f.id === me?.id, pin: f.id === pin, phone: !!f.phone }));
  if (me && !rows.some((r) => r.me)) rows.push({ place, name: me.name, cloud: cloudOf(me.score), score: me.score, me: true, phone: !!me.phone });
  const at = rows.findIndex((r) => r.score < par);
  rows.splice(at < 0 ? rows.length : at, 0, { place: 0, name: 'Autopilot', cloud: cloudOf(par), score: par, me: false, par: true });
  return rows;
}
