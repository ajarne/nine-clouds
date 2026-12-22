import { onExit, recover } from '../render/recover.ts';
import { planSky } from '../sim/bots.ts';
import { idOf, skyById, skyIndexOfDay, skyName } from '../sim/daily.ts';
import { CLOUDS, DT, cloudRadius, cloudReached } from '../sim/rules.ts';
import { Playback } from '../sim/playback.ts';
import { Race } from '../ui/race.ts';
import { Run, type Tap } from '../sim/run.ts';
import type { Sky } from '../sim/sky.ts';
import { SKIES } from '../sim/skies.ts';
import { Pace } from '../render/pace.ts';
import { Renderer } from '../render/renderer.ts';
import { smooth, Stage } from '../render/stage.ts';
import { View } from '../render/view.ts';
import { arrive } from '../store/arrivals.ts';
import { Bus, type Message } from '../store/bus.ts';
import { homeAddress, linkTo } from '../store/share.ts';
import { Store, type Flight } from '../store/store.ts';
import { Desk } from '../ui/desk.ts';
import { cloudIcon, gliderIcon } from '../ui/icons.ts';
import { slipFor, takeCard } from '../ui/ui.ts';

const ROWS = 9;
/** With the queue's own strip below them, on a wide and on an upright screen. */
const ROWS_DESK = 7;
const ROWS_DESK_TALL = 6;
/** Tells the player's window every so many seconds that this one is there. */
const HERE = 1.5;
/** The live picture runs this far behind the pilot, so that every tap is known before its tick. */
const BEHIND = 0.28;
/** How long the last pilot can scan their flight here, while the next one is already flying. */
const CODE_SECONDS = 45;

interface Row {
  key: string;
  name: string;
  score: number;
  kind: 'flight' | 'live' | 'par';
  fresh: boolean;
  /** Flown on a phone in the queue. */
  phone?: boolean;
}

/**
 * The second screen. It never receives video: it knows the sky and the taps, and flies the same
 * flight itself. While nobody plays it shows the best flight of the day, again from its taps.
 */
export class BoardScreen {
  private readonly view = new View();
  private readonly store = new Store();
  private readonly bus = new Bus();
  private readonly root: HTMLElement;
  private renderer: Renderer;
  private stage: Stage;
  pace: Pace;
  onResize: () => void = () => {};
  private sky!: Sky;
  private index = -1;
  private par = { taps: [] as Tap[], score: 0 };
  private mode: 'live' | 'replay' = 'replay';
  private run: Run;
  private queue: Tap[] = [];
  private n = 0;
  private flight = '';
  private readonly race: Race;
  private ghost: Playback | null = null;
  private clock = { tick: 0, at: 0, rate: 1, over: false };
  private me: string | null = null;
  private codeUntil = 0;
  private after = 0;
  private turn = 0;
  private time = 0;
  private last = 0;
  private lost = false;
  private readonly rows = new Map<string, HTMLElement>();
  private shown = '';
  private readonly desk: Desk;
  /** Flights from the queue that the big screen has not shown yet. */
  private guests: Flight[] = [];
  /** The flight that is being shown again. */
  private showing = '';
  private here = 0;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement, quality: number | null) {
    this.root = root;
    root.innerHTML = `
      <div class="b-live sky-text">
        <p class="b-what"></p>
        <p class="b-who"></p>
        <p class="race"></p>
      </div>
      <div class="b-stock">
        <div class="squad">${gliderIcon().repeat(5)}</div>
        <div class="stock">${Array.from({ length: CLOUDS }, (_, i) => cloudIcon(i === CLOUDS - 1 ? 'ninth' : '')).join('')}</div>
      </div>
      <aside class="take b-take off"></aside>
      <aside class="b-side">
        <h1>Today</h1>
        <p class="b-sky"></p>
        <ol class="b-list"></ol>
        <p class="b-sum"></p>
      </aside>
      <section></section>`;
    this.race = new Race(root.querySelector('.race')!);
    this.desk = new Desk(root.querySelector('section')!, (code) => this.arrived(code));
    document.body.classList.add('board');
    document.title = 'Nine Clouds: board';
    this.renderer = new Renderer(canvas);
    onExit(() => this.renderer);
    this.stage = new Stage(this.renderer, this.view);
    /* Both windows share one graphics card, and the pilot's comes first. */
    this.pace = Pace.start(this.renderer, quality, 1);
    this.pace.onLevel = () => this.onResize();
    this.setSky(this.currentId());
    this.run = new Run(this.sky.field);
    this.replayBest();
    this.store.onChange(() => {
      this.invite();
      /* The crew has taken this name off the board, so it has to go from the picture, too. */
      if (this.mode === 'replay' && this.showing && !this.has(this.showing)) this.replayBest();
      this.list();
      this.desk.use(this.store.settings.camera);
    });
    this.desk.onStatus = () => {
      this.here = 0;
      this.list();
    };
    this.desk.use(this.store.settings.camera);
    this.bus.listen((m) => this.hear(m));
    this.bus.send({ t: 'hello' });
    addEventListener('keydown', (e) => {
      if (e.key === 'f' || e.key === 'F') this.fullscreen();
    });
    addEventListener('dblclick', () => this.fullscreen());
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      ({ renderer: this.renderer, stage: this.stage, pace: this.pace } = recover(() => new Renderer(canvas), this.stage, this.sky, this.pace, () => this.onResize()));
      this.onResize();
      this.lost = false;
    });
    this.list();
  }

  private fullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  private currentId(): string {
    const own = this.store.settings.sky;
    return own ? own : idOf(skyIndexOfDay());
  }

  private setSky(id: string): void {
    const i = Number(id.slice(1)) % SKIES.length;
    if (this.index === i) return;
    this.index = i;
    this.sky = skyById(idOf(i));
    this.stage.setSky(this.sky);
    const plan = planSky(this.sky.field);
    this.par = { taps: plan.taps, score: plan.run.score().total };
    this.text('.b-sky', skyName(i));
    this.invite();
  }

  /** The code for the queue: this sky, with the flight to beat in it. */
  private invite(): void {
    const best = this.store.pinned(this.sky.id) ?? this.store.top(this.sky.id, 1)[0];
    this.desk.invite(linkTo(homeAddress(this.store.settings.home), { sky: this.index, name: best?.name ?? '', taps: best?.taps ?? [] }, true));
  }

  private text(sel: string, s: string): void {
    const e = this.root.querySelector(sel)!;
    if (e.textContent !== s) e.textContent = s;
  }

  private hear(m: Message): void {
    switch (m.t) {
      case 'start':
        if (m.flight === this.flight && this.mode === 'live') return;
        this.setSky(m.sky);
        this.mode = 'live';
        this.showing = '';
        this.flight = m.flight;
        this.run = new Run(this.sky.field);
        this.ghost = m.rival ? new Playback(this.sky.field, m.rival.taps) : null;
        this.race.reset(m.rival?.name ?? '');
        this.stage.liningAt.clear();
        this.queue = [];
        this.n = this.run.tick;
        this.after = 0;
        this.me = null;
        this.clock = { tick: this.run.tick, at: this.time, rate: 1, over: false };
        this.list();
        break;
      case 'tap':
        /* Two quick taps can share a tick. The sequence number identifies repeat messages. */
        if (m.flight === this.flight && m.nth === this.run.taps.length + this.queue.length) this.queue.push(m.tap);
        break;
      case 'clock':
        if (m.flight === this.flight) this.clock = { tick: m.tick, at: this.time, rate: m.rate, over: false };
        break;
      case 'end':
        if (m.flight === this.flight) this.clock = { tick: m.tick, at: this.time, rate: 1, over: true };
        break;
      case 'board':
        this.store.reload();
        this.setSky(m.sky);
        this.me = m.me;
        this.flight = '';
        this.list();
        this.offer();
        break;
      case 'idle': {
        const changed = this.sky.id !== m.sky;
        this.setSky(m.sky);
        this.store.reload();
        if (this.mode === 'live' || changed) this.replayBest();
        break;
      }
      case 'lens':
        void this.desk.other().then((camera) => {
          this.store.reload();
          if (camera) this.store.saveSettings({ camera });
          this.desk.use(this.store.settings.camera);
        });
        break;
      default:
    }
  }

  /** The code of the flight that has just been saved, so that nobody has to block the queue to scan it. */
  private offer(): void {
    const f = this.store.flights.find((q) => q.id === this.me);
    const home = homeAddress(this.store.settings.home);
    if (!f || !home) return;
    const card = this.root.querySelector('.b-take')!;
    card.innerHTML = takeCard(linkTo(home, { sky: this.index, name: f.name, taps: f.taps }), '<i></i>', 'Scan to take your flight home. Same sky, your score to beat.');
    card.querySelector('i')!.textContent = f.name;
    card.classList.remove('off');
    this.codeUntil = this.time + CODE_SECONDS;
  }

  /** Somebody from the queue has held up a phone. */
  private arrived(code: string): ReturnType<typeof slipFor> {
    const a = arrive(code, this.sky, this.store);
    if (a?.kind === 'known') {
      this.me = a.flight.id;
      this.list();
    } else if (a?.kind === 'new') {
      this.me = a.flight.id;
      this.guests.push(a.flight);
      this.bus.send({ t: 'landed' });
      if (this.mode === 'replay') this.replayBest();
      this.list();
    }
    return slipFor(a, this.mode === 'replay' ? 'Watch it up there.' : 'Your flight is up next.');
  }

  private has(id: string): boolean {
    return this.store.flights.some((f) => f.id === id);
  }

  /** Between pilots: whoever has just handed in a flight sees it here. Then the flight to beat and the best of the day take turns. */
  private replayBest(): void {
    this.mode = 'replay';
    this.ghost = null;
    this.race.reset('');
    this.flight = '';
    this.guests = this.guests.filter((f) => f.sky === this.sky.id && this.has(f.id));
    const guest = this.guests.shift();
    const top = this.store.top(this.sky.id, 1)[0];
    const pin = this.store.pinned(this.sky.id);
    const showPin = !guest && !!pin && (!top || pin.id === top.id || this.turn++ % 2 === 0);
    const best = guest ?? (showPin ? pin : top);
    this.showing = best?.id ?? '';
    this.run = new Run(this.sky.field);
    this.stage.liningAt.clear();
    this.queue = (best ? best.taps : this.par.taps).slice();
    this.n = this.run.tick;
    this.after = 0;
    this.text('.b-what', guest ? 'From the queue' : showPin ? 'The one to beat' : best ? 'Best flight today' : 'Autopilot');
    this.text('.b-who', best ? `${best.name}, Cloud ${cloudReached(best.score)}` : 'Nobody has flown this sky yet');
    this.list();
  }

  frame(now: number): void {
    const ms = this.last ? now - this.last : 16.7;
    this.last = now;
    if (this.lost) return;
    this.pace.frame(ms);
    this.advance(Math.min(0.1, ms / 1000));
    this.draw();
  }

  advance(dt: number): void {
    this.time += dt;
    this.desk.tick(dt);
    if ((this.here -= dt) <= 0) {
      this.here = HERE;
      this.bus.send({ t: 'here', camera: this.desk.status });
    }
    if (this.codeUntil && this.time > this.codeUntil) {
      this.codeUntil = 0;
      this.root.querySelector('.b-take')!.classList.add('off');
    }
    const run = this.run;
    if (this.mode === 'live') {
      const c = this.clock;
      const known = c.over ? Infinity : c.tick;
      const want = Math.min(known, c.tick + ((this.time - c.at - BEHIND) * c.rate) / DT);
      const gap = want - this.n;
      /* Opened in mid-flight: the past takes no time to fly. Otherwise drift gently into step. */
      if (gap > 400) this.n = want;
      else this.n = Math.min(known, this.n + Math.max(0, (dt / DT) * c.rate + gap * Math.min(1, dt * 3)));
    } else this.n += dt / DT;
    while (run.tick < Math.floor(this.n) && !run.ended) {
      while (this.queue.length && this.queue[0]!.tick <= run.tick + 1) {
        const t = this.queue.shift()!;
        run.tap(t.x, t.y);
      }
      run.step();
      for (const e of run.events) if (e.type === 'stop' && e.count === 2) this.stage.liningAt.set(e.cloud, e.tick);
    }
    if (run.ended) {
      this.after += dt;
      if (this.after > (this.mode === 'live' ? 40 : 4.5)) this.replayBest();
    }
    if (this.mode === 'live') {
      const s = run.score();
      if (this.ghost) this.race.show(this.ghost.gap(run));
      this.text('.b-what', run.ended ? 'Landed' : 'Flying now');
      this.text('.b-who', run.ended ? `Cloud ${cloudReached(s.total)}, ${s.home} of 5 home` : `${s.total.toLocaleString('en-US')} points`);
      this.list();
    }
    const stock = this.root.querySelectorAll('.b-stock .stock svg');
    stock.forEach((e, i) => e.classList.toggle('used', i < run.clouds.length));
    this.root.querySelectorAll('.b-stock .squad svg').forEach((e, i) => {
      e.classList.toggle('lost', run.status[i] === 1);
      e.classList.toggle('home', run.status[i] === 2);
    });
  }

  /** The table. The flight in the air has a row too, and it climbs while the score does. */
  private list(): void {
    const room = !this.desk.on ? ROWS : innerHeight > innerWidth ? ROWS_DESK_TALL : ROWS_DESK;
    const top = this.store.top(this.sky.id, room);
    const rows: Row[] = top.map((f: Flight) => ({ key: f.id, name: f.name, score: f.score, kind: 'flight', fresh: f.id === this.me, phone: !!f.phone }));
    if (this.mode === 'live' && this.flight) {
      const score = this.run.score().total;
      if (score > 0) rows.push({ key: 'live', name: 'Flying now', score, kind: 'live', fresh: false });
    }
    rows.push({ key: 'par', name: 'Autopilot', score: this.par.score, kind: 'par', fresh: false });
    /* Equal scores: whoever was first stays ahead, and the live flight has to beat them. */
    const rank = (r: Row): number => (r.kind === 'flight' ? 0 : r.kind === 'live' ? 1 : 2);
    rows.sort((a, b) => b.score - a.score || rank(a) - rank(b));
    let cut = rows.slice(0, room);
    /* The flight in the air, or the one that has just been handed in, is always on the list. */
    const live = rows.findIndex((r) => r.kind === 'live');
    const shown = live >= room ? rows[live]! : live < 0 ? this.newcomer(top) : null;
    if (shown) cut = [...rows.slice(0, room - 1), shown];
    const sign = JSON.stringify(cut) + this.store.flights.length + this.store.settings.pin + room;
    if (sign === this.shown) return;
    this.shown = sign;
    const list = this.root.querySelector('.b-list')!;
    const keep = new Set<string>();
    let place = 0;
    cut.forEach((r, i) => {
      keep.add(r.key);
      let li = this.rows.get(r.key);
      if (!li) {
        li = document.createElement('li');
        li.innerHTML = `<span class="n"></span><span class="who"></span><span class="at">${cloudIcon()}<i></i></span><span class="pts"></span>`;
        this.rows.set(r.key, li);
        list.append(li);
      }
      li.className = `${r.kind} ${r.fresh ? 'fresh' : ''} ${r.phone ? 'phone' : ''} ${r.key === this.store.settings.pin ? 'pin' : ''}`;
      li.style.setProperty('--i', String(i));
      if (r.kind !== 'par') place = r.kind === 'live' ? this.store.placeOf(this.sky.id, r.score) : r.kind === 'flight' && !top.some((f) => f.id === r.key) ? this.store.placeOf(this.sky.id, r.score + 1) : place + 1;
      const [a, b, c, d] = li.children;
      a!.textContent = r.kind === 'par' ? '' : String(place);
      b!.textContent = r.name;
      c!.querySelector('i')!.textContent = String(cloudReached(r.score));
      d!.textContent = r.score.toLocaleString('en-US');
    });
    for (const [k, li] of this.rows) {
      if (!keep.has(k)) {
        li.remove();
        this.rows.delete(k);
      }
    }
    const flights = this.store.count(this.sky.id);
    const home = this.store.flights.reduce((n, f) => (f.sky === this.sky.id ? n + f.home : n), 0);
    this.text('.b-sum', flights ? `${flights} ${flights === 1 ? 'flight' : 'flights'} today, ${home} ${home === 1 ? 'glider' : 'gliders'} home` : 'Be the first to fly it');
  }

  /** The row of a flight that has just come in from the queue, if it is too far down for the table. */
  private newcomer(top: Flight[]): Row | null {
    const f = this.me && !top.some((q) => q.id === this.me) ? this.store.flights.find((q) => q.id === this.me && q.sky === this.sky.id && q.phone) : null;
    return f ? { key: f.id, name: f.name, score: f.score, kind: 'flight', fresh: true, phone: true } : null;
  }

  draw(): void {
    const tall = innerHeight > innerWidth;
    this.view.safe = tall ? { x: 0, y: 0.05, w: 1, h: this.desk.on ? 0.32 : 0.4 } : { x: 0, y: 0.05, w: 0.66, h: 0.9 - this.desk.share };
    const run = this.run;
    const t = this.time;
    let cam = this.stage.cameraAt(Math.max(this.n, 141));
    if (run.ended && run.flyingCount === 0 && run.score().home === 0) cam += (this.stage.homeX - cam) * smooth(0.5, 2.2, this.after);
    this.stage.begin(t, cam);
    this.stage.lamps(this.n, run, t, 0);
    this.stage.route(this.n, t, 1);
    this.stage.squad(run, this.n, t, null);
    this.stage.clouds(run, this.n);
    this.stage.home(run, t, this.n);
    if (this.mode === 'replay' && this.queue.length) {
      const q = this.queue[0]!;
      if (q.tick - this.n < 95) this.stage.press(q.x, q.y, cloudRadius(run.clouds.length), 1 - (q.tick - this.n) / 95, t);
    }
    const from = this.sky.field.start;
    const veil = this.mode === 'replay' ? 1 - smooth(from, from + 54, this.n) + smooth(3.8, 4.5, this.after) : 0;
    this.stage.frame.whiteout = Math.min(1, veil);
    this.stage.end();
  }

  /** For tests. */
  get state(): { mode: string; tick: number; hash: number; clouds: number; me: string | null } {
    return { mode: this.mode, tick: this.run.tick, hash: this.run.hash(), clouds: this.run.clouds.length, me: this.me };
  }
}
