import { onExit, recover } from './render/recover.ts';
import { planSky } from './sim/bots.ts';
import { reviewing, type Review } from './sim/coach.ts';
import { idOf, skyById, skyIndexOfDay, skyName } from './sim/daily.ts';
import { Playback, comparison, type Comparison } from './sim/playback.ts';
import { nearestLamp } from './sim/field.ts';
import { lessonOf, settled, type Lesson } from './sim/lesson.ts';
import { CLOUDS, DT, SQUAD, cloudLife, cloudRadius, cloudReached, heatFactor, HEAT_LIFE, PTS_CLOSE, PTS_LINING, PTS_LINING_3, PTS_SKY } from './sim/rules.ts';
import { replay, Run, type RunEvent, type Tap } from './sim/run.ts';
import type { Sky } from './sim/sky.ts';
import { SKIES } from './sim/skies.ts';
import { tempo } from './sim/tempo.ts';
import { titleMask } from './render/letters.ts';
import { Pace } from './render/pace.ts';
import { Renderer } from './render/renderer.ts';
import { smooth, Stage } from './render/stage.ts';
import { View } from './render/view.ts';
import type { Scene, Sound } from './audio/sound.ts';
import { arrive } from './store/arrivals.ts';
import { Bus, type Rival } from './store/bus.ts';
import { callsign, isClean } from './store/names.ts';
import { fromBooth, homeAddress, linkTo, passFor, readLink } from './store/share.ts';
import { Store, type Flight } from './store/store.ts';
import { Desk } from './ui/desk.ts';
import { ordinal, rowsFor, slipFor, Ui, type Take } from './ui/ui.ts';

type Phase = 'title' | 'demo' | 'showranks' | 'play' | 'outro' | 'result' | 'ranks';

const TITLE_SECONDS = 10;
const RANKS_SECONDS = 7;
/** Nobody touches anything: how long until the next pilot finds a fresh title screen. */
const IDLE_RESULT = 30;
const IDLE_EMPTY = 10;
const IDLE_RANKS = 14;
/** Longer when there is a code to scan. */
const IDLE_CODE = 26;
/** The board says every other second that it is there. After this long it is not. */
const BOARD_GONE = 5;
/** A visitor's own phone, not a touch screen at the booth. */
const PHONE = '(pointer: coarse) and (max-width: 560px), (pointer: coarse) and (max-height: 520px)';
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'] as const;

interface ScreenBox {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
}

interface Demo {
  run: Run;
  taps: Tap[];
  next: number;
  until: number;
  board: number;
}

export interface AppOptions {
  quality: number | null;
  /** Simulated seconds per real second, for soak tests. */
  speed: number;
  idle: number;
}

export class App {
  readonly canvas: HTMLCanvasElement;
  readonly view = new View();
  readonly store = new Store();
  readonly bus = new Bus();
  readonly ui: Ui;
  readonly sound: Sound;
  /** The queue's strip. It is on the board if there is one, otherwise in this window between two flights. */
  readonly desk: Desk;
  renderer: Renderer;
  stage: Stage;
  pace: Pace;
  onResize: () => void = () => {};
  sky!: Sky;
  skyIndex = 0;
  phase: Phase = 'title';
  run: Run | null = null;
  /** Fractional tick of the flight on screen. */
  n = 0;
  time = 0;
  flightsDone = 0;
  /** Lets a test pilot fly: called right before every tick of a flight. */
  auto: ((run: Run) => void) | null = null;
  /** Milliseconds of script per frame and input-to-picture delays, for the test tools. */
  readonly probe = { on: false, script: [] as number[], delay: [] as number[], tapAt: 0 };
  private readonly opts: AppOptions;
  private par = { taps: [] as Tap[], perCloud: 1, score: 0 };
  private mark: Lesson = { lamp: 0, x: 0, y: 0, from: 0, until: 0 };
  private phaseT = 0;
  private last = 0;
  private slow = 1;
  private hold = 0;
  /** This flight shows where the first cloud goes. Not for somebody who has just flown one. */
  private lesson = true;
  private taught = false;
  /** The first light is taken care of, by the marked cloud or by any other. */
  private safe = false;
  private advice: Review | null = null;
  /** The coach flies the flight again a few dozen times, a little in every frame. */
  private thinking: Generator<void, Review> | null = null;
  private sayFor = 0;
  private joinTime = 0;
  private wipe = { t: 1, then: null as null | (() => void) };
  private camFrom = 0;
  private camX = 0;
  private demo: Demo | null = null;
  private demoBoard = 0;
  private flightId = '';
  private callSeed = 1;
  private lastName = '';
  private saved: Flight | null = null;
  /** A flight that came in through a code or a link: its sky is flown until the crew picks another. */
  private visit: Flight | null = null;
  /** The sky of a code without a flight in it. */
  private invited = '';
  /** This is a phone in the queue: its flights go back to the booth. */
  private guest = false;
  private board = { at: -99, camera: '' };
  /** A handoff is one flight on this particular sky. It never replaces a guest pinned by the crew. */
  private handoff: Flight | null = null;
  private race: { rival: Rival; ghost: Playback } | null = null;
  private clip: { data: Comparison; after: boolean; elapsed: number } | null = null;
  private idleFor = 0;
  private hasCode = false;
  private lastClock = 0;
  /** Last pointer position, in canvas pixels. The board moves underneath it. */
  private readonly pointer = { x: 0, y: 0, seen: false, down: false, kind: 'mouse', id: -1, show: 0 };
  private crewHold = 0;
  /** A button that deletes asks once more: the action it is waiting for. */
  private armed = '';
  private dim = 1;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement, sound: Sound, opts: AppOptions) {
    this.canvas = canvas;
    this.sound = sound;
    this.opts = opts;
    this.ui = new Ui(root, {
      save: (name) => this.save(name),
      again: () => this.start(true),
      challenge: () => {
        if (!this.saved || this.phase !== 'ranks') return;
        const rival = this.saved;
        this.lastName = '';
        this.through(() => this.enterTitle(rival));
      },
      send: () => void this.send(),
      watch: () => this.watch(),
      switchClip: (after) => this.switchClip(after),
      closeClip: () => this.closeClip(),
      done: () => this.toTitle(true),
      reroll: () => callsign(++this.callSeed * 7919 + Date.now()),
      poke: () => {
        this.idleFor = 0;
        this.sound.key();
      },
      crew: (a) => this.crewAction(a),
    });
    this.desk = new Desk(root.appendChild(document.createElement('section')), (code) => this.arrived(code));
    this.desk.onStatus = () => {
      if (this.ui.crewOpen) this.crew(true);
    };
    this.renderer = this.makeRenderer();
    onExit(() => this.renderer);
    this.stage = new Stage(this.renderer, this.view);
    this.pace = Pace.start(this.renderer, opts.quality);
    this.pace.onLevel = () => this.onResize();
    this.sound.volume(this.store.settings.sound);
    const home = new URLSearchParams(location.search).get('home');
    if (home !== null) this.store.saveSettings({ home });
    this.receive();
    this.pickSky();
    this.listen();
    this.enterTitle();
    this.recall();
    this.store.onChange(() => this.refreshTitle());
    this.bus.listen((m) => {
      if (m.t === 'hello') this.announce();
      else if (m.t === 'here') {
        const news = m.camera !== this.board.camera;
        this.board = { at: this.time, camera: m.camera };
        if (news && this.ui.crewOpen) this.crew(true);
      } else if (m.t === 'landed') {
        this.store.reload();
        const f = this.latest();
        if (f && this.phase !== 'play') this.sound.verdict(cloudReached(f.score));
      }
    });
  }

  private get boardOpen(): boolean {
    return this.time - this.board.at < BOARD_GONE;
  }

  /** Somebody has held up a phone to the camera of this window. */
  private arrived(code: string): ReturnType<typeof slipFor> {
    const a = arrive(code, this.sky, this.store);
    if (a?.kind === 'new') {
      this.sound.verdict(cloudReached(a.flight.score));
      this.bus.send({ t: 'board', sky: this.sky.id, me: a.flight.id });
      this.through(() => this.enterShowRanks(a.flight, a.place));
    }
    return slipFor(a);
  }

  private makeRenderer(): Renderer {
    const r = new Renderer(this.canvas);
    const m = titleMask();
    r.setMask(m.data, m.w, m.h);
    return r;
  }

  /** Somebody has opened a flight from a code: the same sky, with that flight as the one to beat. */
  private receive(): void {
    const s = readLink(location.hash);
    if (!s) return;
    const sky = idOf(s.sky);
    this.guest = fromBooth(location.hash);
    this.visit = null;
    this.invited = s.taps.length ? '' : sky;
    if (this.invited) return;
    const run = replay(skyById(sky).field, s.taps);
    const r = run.score();
    const id = `link-${location.hash.slice(3)}`;
    const name = s.name && isClean(s.name) ? s.name : 'A friend';
    this.visit = { id, at: Date.now(), sky, name, score: r.total, home: r.home, used: r.used, linings: r.linings + r.triples, taps: run.taps };
    if (!this.store.flights.some((f) => f.id === id)) void this.store.add(this.visit);
    this.store.saveSettings({ pin: id });
  }

  /* Sky */

  private pickSky(sky?: string): void {
    const own = sky ?? this.visit?.sky ?? (this.invited || this.store.settings.sky);
    const i = own ? Number(own.slice(1)) % SKIES.length : skyIndexOfDay();
    if (this.sky && this.sky.id === idOf(i)) return;
    this.skyIndex = i;
    this.sky = skyById(idOf(i));
    const plan = planSky(this.sky.field);
    const s = plan.run.score();
    this.par = { taps: plan.taps, perCloud: s.used ? s.stops / s.used : 1, score: s.total };
    this.stage.setSky(this.sky);
    this.mark = lessonOf(this.sky.field);
  }

  private announce(): void {
    if (this.phase === 'play' && this.run) {
      this.bus.send({ t: 'start', sky: this.sky.id, flight: this.flightId, rival: this.race?.rival ?? null });
      this.run.taps.forEach((tap, nth) => this.bus.send({ t: 'tap', flight: this.flightId, tap, nth }));
    } else this.bus.send({ t: 'idle', sky: this.sky.id });
  }

  /* Phases */

  private enter(p: Phase): void {
    this.phase = p;
    const scene: Record<Phase, Scene> = { title: 'title', demo: 'title', showranks: 'title', play: 'sky1', outro: 'home', result: 'home', ranks: 'home' };
    this.sound.play(scene[p]);
    this.desk.looking = p === 'title' || p === 'demo' || p === 'showranks';
    document.body.classList.toggle('between', this.desk.looking);
    if (p !== 'play') this.sound.danger(0);
    this.phaseT = 0;
    this.idleFor = 0;
    document.body.classList.toggle('playing', p === 'play' || p === 'outro');
  }

  private refreshTitle(): void {
    const pin = this.handoff ?? this.store.pinned(this.sky.id);
    const best = pin ?? this.store.top(this.sky.id, 1)[0];
    this.desk.invite(linkTo(homeAddress(this.store.settings.home), { sky: this.skyIndex, name: best?.name ?? '', taps: best?.taps ?? [] }, true));
    this.ui.today(
      best
        ? `${pin ? 'The one to beat' : "Best through today's sky"}<br /><strong>Cloud ${cloudReached(best.score)}</strong> by <strong></strong>`
        : `Today's sky: ${skyName(this.skyIndex)}<br />Nobody has flown it yet`,
    );
    if (best) {
      const s = document.querySelectorAll('.today strong')[1];
      if (s) s.textContent = best.name;
    }
  }

  private enterTitle(handoff: Flight | null = null): void {
    this.handoff = handoff;
    this.race = null;
    this.clip = null;
    this.enter('title');
    this.run = null;
    this.demo = null;
    this.saved = null;
    this.taught = false;
    this.n = 0;
    this.camX = this.stage.titleX;
    this.pickSky(handoff?.sky);
    this.refreshTitle();
    this.ui.say(handoff ? `Beat ${handoff.name} · ${handoff.score.toLocaleString('en-US')} points` : this.visit ? `${this.visit.name} reached Cloud ${cloudReached(this.visit.score)} in this sky. Your turn.` : this.guest ? 'This is the sky they fly at the booth. Your turn.' : 'Stop the light. Bring your squad home.');
    this.ui.show('title');
    document.querySelector('.title')!.classList.remove('demo');
    this.bus.send({ t: 'idle', sky: this.sky.id });
  }

  /** Back to the start for the next pilot, through a bank of mist. */
  toTitle(fresh: boolean): void {
    if (fresh) this.lastName = '';
    this.through(() => this.enterTitle());
  }

  /** True while mist covers the change from one scene to the next. */
  get wiping(): boolean {
    return !!this.wipe.then;
  }

  private through(then: () => void): void {
    if (this.wipe.then) return;
    this.wipe = { t: 0, then };
  }

  private enterDemo(): void {
    const board = this.demoBoard++ % 3;
    const f = this.sky.field;
    /* The demo pilot misses the first light on purpose, so that people see what light does. */
    const skip = f.enter[board]!;
    const taps = this.par.taps.filter((t) => t.tick > 0);
    const first = taps.findIndex((t) => t.tick >= skip - 150);
    if (board === 0 && first >= 0) taps.splice(first, 1);
    const run = new Run(f);
    const demo: Demo = { run, taps, next: 0, until: f.enter[board + 1]! - 40, board };
    const from = Math.max(0, skip - 210);
    this.stage.liningAt.clear();
    while (run.tick < from && !run.ended) this.stepDemo(demo);
    this.demo = demo;
    this.n = run.tick;
    this.enter('demo');
    this.ui.say('');
    this.ui.show('title');
    document.querySelector('.title')!.classList.add('demo');
  }

  private stepDemo(d: Demo): void {
    while (d.next < d.taps.length && d.taps[d.next]!.tick <= d.run.tick + 1) {
      const t = d.taps[d.next++]!;
      d.run.tap(t.x, t.y);
    }
    d.run.step();
    this.track(d.run);
  }

  private track(run: Run): void {
    for (const e of run.events) if (e.type === 'stop' && e.count === 2) this.stage.liningAt.set(e.cloud, e.tick);
  }

  /** The board of the day, or the place of a flight that has just come in from the queue. */
  private enterShowRanks(me: Flight | null = null, place = 0): void {
    this.enter('showranks');
    this.camX = this.stage.homeX;
    this.demo = null;
    /* Whoever has come home rests in the cloud next to the list. */
    this.run = me ? replay(this.sky.field, me.taps) : null;
    this.n = this.run?.tick ?? 0;
    /* The queue's strip takes the space of two rows, and a newcomer far down needs one more. */
    const top = this.store.top(this.sky.id, (this.desk.on ? 6 : 8) - (me && place > 6 ? 2 : 0));
    this.ui.ranks(me ? `${ordinal(place)} today` : 'Today', rowsFor(top, me, place, this.par.score, this.store.settings.pin, cloudReached), false);
  }

  /** One tap is enough: the squad leaves the title picture and is under way. */
  start(retry = false): void {
    if (this.wipe.then) return;
    this.sound.unlock();
    const go = (): void => {
      const last = retry ? this.saved : null;
      this.pickSky(this.handoff?.sky ?? last?.sky);
      const target = this.handoff ?? this.store.pinned(this.sky.id) ?? last;
      const rival = target ? { name: target === last ? 'Last flight' : target.name, taps: target.taps } : null;
      this.race = rival ? { rival, ghost: new Playback(this.sky.field, rival.taps) } : null;
      this.ui.race.reset(rival?.name ?? '');
      this.handoff = null;
      this.run = new Run(this.sky.field);
      this.n = this.run.tick;
      this.slow = 1;
      this.hold = 0;
      this.lesson = !this.taught;
      this.safe = false;
      this.sayFor = 0;
      this.joinTime = this.time;
      this.saved = null;
      this.demo = null;
      this.flightId = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
      this.stage.liningAt.clear();
      this.points = 0;
      this.hot = false;
      this.freeze = 0;
      this.ui.hud(0, this.run.status, 0);
      this.enter('play');
      this.ui.show('play');
      this.sound.start();
      this.bus.send({ t: 'start', sky: this.sky.id, flight: this.flightId, rival: this.race?.rival ?? null });
    };
    if (this.phase === 'title') go();
    else this.through(go);
  }

  private finish(): void {
    const run = this.run!;
    this.camFrom = this.camX;
    this.enter('outro');
    this.ui.hint('');
    this.ui.here(null);
    this.advice = null;
    this.thinking = reviewing(run, this.par.score);
    this.bus.send({ t: 'end', flight: this.flightId, tick: run.tick });
  }

  /** Lets the coach think for so many milliseconds, or until there is an answer. */
  private think(ms = Infinity): void {
    const until = performance.now() + ms;
    while (this.thinking && performance.now() < until) {
      const r = this.thinking.next();
      if (!r.done) continue;
      this.advice = r.value;
      this.thinking = null;
    }
  }

  private enterResult(): void {
    const run = this.run!;
    const s = run.score();
    const cloud = cloudReached(s.total);
    const k = (n: number): string => n.toLocaleString('en-US');
    const lines: Array<[string, string]> = [[`${s.home} of ${SQUAD} gliders home`, k(s.homePts)]];
    if (s.full) lines.push(['Full squad', k(s.fullPts)]);
    if (s.lostPts) lines.push(['Skies cleared by lost gliders', k(s.lostPts)]);
    const cloudsThat = (n: number): string => (n === 1 ? '1 cloud' : `${n} clouds`);
    if (s.linings) lines.push([`${cloudsThat(s.linings)} stopped two lights`, k(s.linings * PTS_LINING)]);
    if (s.triples) lines.push([`${cloudsThat(s.triples)} stopped three lights`, k(s.triples * PTS_LINING_3)]);
    if (s.closeCalls) lines.push([s.closeCalls === 1 ? '1 close call' : `${s.closeCalls} close calls`, k(s.closePts)]);
    if (s.keptPts) lines.push([`${cloudsThat(s.kept)} left over`, k(s.keptPts)]);
    if (s.shadePts) lines.push([`${Math.round(run.shade * DT)} seconds of light stopped`, k(s.shadePts)]);
    const { prizeFrom, prizeText } = this.store.settings;
    this.callSeed = (Date.now() ^ (this.flightsDone * 7919)) >>> 0;
    this.think();
    const advice = this.advice!;
    this.enter('result');
    this.ui.result(
      {
        cloud,
        total: s.total,
        lines,
        coach: advice.tip,
        replay: !!advice.change,
        /* The number to work on, what a controller would call value per smoke. Not on the first flight. */
        stat: this.lesson || !s.used ? '' : `Lights stopped per cloud: ${advice.perCloud.toFixed(1)}. Autopilot: ${this.par.perCloud.toFixed(1)}.`,
        prize: prizeFrom > 0 && cloud >= prizeFrom ? prizeText : '',
        note: this.standing(s.total),
        name: this.lastName || callsign(this.callSeed),
      },
      (kind, i) => {
        if (kind === 'line') this.sound.line(i);
        else if (kind === 'rung') this.sound.rung(i);
        else this.sound.verdict(cloud);
      },
    );
  }

  /** Where this score stands, and how it compares with the flight to beat. */
  private standing(total: number): string {
    const place = `${ordinal(this.store.placeOf(this.sky.id, total))} place today`;
    if (!this.race) return place;
    const d = total - this.race.ghost.at(Infinity).score().total;
    const margin = Math.abs(d).toLocaleString('en-US');
    const name = this.race.rival.name;
    return `${place} · ${d === 0 ? 'Tied with' : d > 0 ? `${margin} ahead of` : `${margin} behind`} ${name}`;
  }

  /** Replay the exact cloud that the coach changed. Neither recording can become a ranked flight. */
  private watch(): void {
    const change = this.advice?.change;
    if (this.phase !== 'result' || !this.run || !change || this.ui.keysOpen || this.wiping) return;
    this.clip = { data: comparison(this.run.field, this.run.taps, change.taps), after: false, elapsed: 0 };
    this.switchClip(false);
  }

  private switchClip(after: boolean): void {
    if (!this.clip) return;
    this.clip.after = after;
    this.clip.elapsed = 0;
    this.idleFor = 0;
    const s = after ? this.advice!.change! : this.run!.score();
    this.ui.clip(after, this.clip.data.action, s.total, s.home);
    this.ui.clipTime(0);
  }

  private closeClip(): void {
    if (!this.clip) return;
    this.clip = null;
    this.stage.liningAt.clear();
    this.ui.closeClip();
    this.idleFor = 0;
  }

  /** The pilot has walked off. Their flight is filed; a start by accident, without a single cloud, is not. */
  private abandon(): void {
    this.ui.closeKeys();
    if (this.run!.taps.length) this.save(this.lastName || callsign(this.callSeed));
    else this.toTitle(true);
  }

  private save(name: string): void {
    if (this.clip || this.phase !== 'result' || this.saved || !this.run) return;
    const s = this.run.score();
    const flight: Flight = {
      id: this.flightId,
      at: Date.now(),
      sky: this.sky.id,
      name,
      score: s.total,
      home: s.home,
      used: s.used,
      linings: s.linings + s.triples,
      taps: this.run.taps.slice(),
    };
    const place = this.store.placeOf(this.sky.id, s.total);
    this.saved = flight;
    this.lastName = name;
    this.flightsDone++;
    void this.store.add(flight);
    this.bus.send({ t: 'board', sky: this.sky.id, me: flight.id });
    this.enter('ranks');
    /* On a phone in the queue the code needs the space. */
    const top = this.store.top(this.sky.id, this.guest ? 3 : place <= 8 ? 8 : 6);
    const take = this.takeFor(flight);
    this.hasCode = !!take;
    this.ui.ranks(take?.kind === 'pass' ? `Cloud ${cloudReached(s.total)}` : `${ordinal(place)} today`, rowsFor(top, flight, place, this.par.score, this.store.settings.pin, cloudReached), true, take);
  }

  /** The best flight that was flown on this phone, not the one that came with the code. */
  private own(): Flight | undefined {
    return this.store.flights.find((q) => q.sky === this.sky.id && !q.id.startsWith('link-'));
  }

  /** Phones forget pages while their owner waits in a queue. Whoever comes back with a flight finds its code again. */
  private recall(): void {
    const f = this.guest ? this.own() : undefined;
    if (!f) return;
    this.saved = f;
    this.lastName = f.name;
    this.run = replay(this.sky.field, f.taps);
    this.n = this.run.tick + 2 / DT;
    this.camX = this.stage.homeX;
    this.enter('ranks');
    this.ui.ranks(`Cloud ${cloudReached(f.score)}`, rowsFor(this.store.top(this.sky.id, 3), f, this.store.placeOf(this.sky.id, f.score + 1), this.par.score, this.store.settings.pin, cloudReached), true, this.takeFor(f));
  }

  /** What to do with this flight: take it home from a booth, pass it on from a phone, or bring it from the queue to the booth. */
  private takeFor(f: Flight): Take | null {
    if (this.guest) {
      const best = this.own() ?? f;
      return { kind: 'pass', code: passFor({ sky: this.skyIndex, name: best.name, taps: best.taps }), best: best.id === f.id ? '' : best.score.toLocaleString('en-US') };
    }
    const home = homeAddress(this.store.settings.home);
    return home ? { kind: matchMedia(PHONE).matches ? 'phone' : 'booth', code: linkTo(home, { sky: this.skyIndex, name: f.name, taps: f.taps }) } : null;
  }

  /** From a phone: the same link that is in the code, through whatever the visitor uses to write to friends. */
  private async send(): Promise<void> {
    const f = (this.guest && this.own()) || this.saved;
    if (!f) return;
    const url = linkTo(homeAddress(this.store.settings.home), { sky: this.skyIndex, name: f.name, taps: f.taps });
    const text = `I reached Cloud ${cloudReached(f.score)} in Nine Clouds. Same sky, your turn.`;
    try {
      if (navigator.share) await navigator.share({ title: 'Nine Clouds', text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        this.ui.sent('Link copied');
      }
    } catch {
      /* Closed again without sending. */
    }
  }

  /* Input */

  private listen(): void {
    const c = this.canvas;
    const at = (e: PointerEvent): [number, number] => {
      const r = c.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height];
    };
    const drop = (): void => this.place(...this.view.toWorld(this.pointer.x, this.pointer.y));
    const own = (e: Event): boolean => {
      const t = e.target as Element | null;
      return !t?.closest?.('button, .keys, .crew');
    };
    addEventListener('pointerdown', (e) => {
      this.idleFor = 0;
      this.sound.unlock();
      const p = this.pointer;
      p.kind = e.pointerType;
      [p.x, p.y] = at(e);
      p.seen = true;
      if (!own(e)) return;
      if (e.clientX < 90 && e.clientY < 90 && this.phase !== 'play') this.crewHold = 0.0001;
      if (this.ui.crewOpen || this.ui.keysOpen) return;
      if (this.phase === 'title' || this.phase === 'demo' || this.phase === 'showranks') {
        if (!this.crewHold) this.start();
        return;
      }
      if (this.phase !== 'play' || e.button > 0) return;
      if (e.pointerType === 'mouse') {
        drop();
        this.probe.tapAt = e.timeStamp;
      } else if (!p.down) {
        /* On glass the cloud follows the finger and lands where it lifts. */
        p.down = true;
        p.id = e.pointerId;
      }
    });
    addEventListener('pointermove', (e) => {
      const p = this.pointer;
      if (p.down && e.pointerId !== p.id) return;
      p.kind = e.pointerType;
      [p.x, p.y] = at(e);
      p.seen = true;
    });
    const up = (e: PointerEvent): void => {
      /* A finger only counts as a gesture that may start sound when it lifts. */
      if (e.type === 'pointerup') this.sound.unlock();
      const p = this.pointer;
      if (this.crewHold) {
        const tap = this.crewHold < 1.2;
        this.crewHold = 0;
        if (tap && !this.ui.crewOpen && (this.phase === 'title' || this.phase === 'demo' || this.phase === 'showranks')) this.start();
      }
      if (!p.down || e.pointerId !== p.id) return;
      p.down = false;
      [p.x, p.y] = at(e);
      if (this.phase === 'play' && e.type === 'pointerup') drop();
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('contextmenu', (e) => e.preventDefault());
    /* Nothing scrolls here, and two fingers on a touch pad must not zoom the page. */
    addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    addEventListener('keydown', (e) => {
      if (this.ui.keysOpen || e.repeat) return;
      this.idleFor = 0;
      if (e.key === 'Escape' && this.clip && !this.ui.crewOpen) this.closeClip();
      else if (e.key === 'o' || e.key === 'O') this.crew(!this.ui.crewOpen);
      else if (e.key === 'Escape' && this.ui.crewOpen) this.crew(false);
      else if (e.key === 'f' || e.key === 'F') this.fullscreen();
      else if ((e.key === ' ' || e.key === 'Enter') && !(e.target as Element).closest?.('button')) {
        if (this.phase === 'title' || this.phase === 'demo' || this.phase === 'showranks') this.start();
      }
    });
    addEventListener('blur', () => (this.pointer.down = false));
    addEventListener('hashchange', () => {
      this.receive();
      this.toTitle(true);
    });
    document.addEventListener('visibilitychange', () => this.sound.sleep(document.hidden));
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    c.addEventListener('webglcontextrestored', () => this.rebuild());
  }

  private lost = false;

  /** The GPU went away and came back: build every texture and buffer again, keep the flight. */
  private rebuild(): void {
    ({ renderer: this.renderer, stage: this.stage, pace: this.pace } = recover(() => this.makeRenderer(), this.stage, this.sky, this.pace, () => this.onResize()));
    this.onResize();
    this.lost = false;
  }

  fullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  place(x: number, y: number): void {
    const run = this.run;
    if (!run || this.phase !== 'play' || !run.tap(x, y)) return;
    this.hold = 0;
    this.slow = 1;
  }

  /* Booth crew */

  private crew(open: boolean): void {
    this.armed = '';
    this.ui.crew(open, this.store.settings, {
      sky: skyName(this.skyIndex),
      flights: this.store.flights.length,
      home: this.store.flights.reduce((n, f) => n + f.home, 0),
      last: this.latest()?.name ?? '',
      pinned: this.store.pinned(this.sky.id)?.name ?? '',
      address: homeAddress(this.store.settings.home),
      camera: this.boardOpen ? this.board.camera : this.desk.status,
      board: this.store.top(this.sky.id, 9).map(({ id, name }) => ({ id, name })),
    });
  }

  private latest(): Flight | null {
    return this.store.flights.reduce<Flight | null>((a, f) => (!a || f.at > a.at ? f : a), null);
  }

  private crewAction(a: string): void {
    const cut = a.indexOf(':');
    const what = cut < 0 ? a : a.slice(0, cut);
    const arg = cut < 0 ? undefined : a.slice(cut + 1);
    if ((what === 'drop' || what === 'wipe') && this.armed !== a) {
      this.crew(true);
      this.armed = a;
      this.ui.crewArm(a, what === 'wipe' ? 'Really clear it?' : 'Really remove it?');
      return;
    }
    if (what === 'close') return this.crew(false);
    if (what === 'full') return this.fullscreen();
    if (what === 'camera') this.store.saveSettings({ camera: arg! });
    else if (what === 'lens') {
      if (this.boardOpen) this.bus.send({ t: 'lens' });
      else void this.desk.other().then((camera) => camera && this.store.saveSettings({ camera }));
    } else if (what === 'sound') {
      this.store.saveSettings({ sound: Number(arg) });
      this.sound.volume(Number(arg));
    } else if (what === 'prize') this.store.saveSettings({ prizeFrom: Number(arg) });
    else if (what === 'sky') {
      this.visit = null;
      this.invited = '';
      this.store.saveSettings({ sky: arg === 'today' ? '' : idOf((this.skyIndex + 1) % SKIES.length) });
      this.enterTitle();
    } else if (what === 'pin') {
      const f = this.latest();
      if (f) this.store.saveSettings({ pin: f.id === this.store.settings.pin ? '' : f.id });
      this.refreshTitle();
      this.bus.send({ t: 'board', sky: this.sky.id, me: null });
    } else if (what === 'drop') {
      void this.store.remove(arg!);
      this.bus.send({ t: 'board', sky: this.sky.id, me: null });
    } else if (what === 'screen') {
      this.openBoard();
      return;
    } else if (what === 'csv') {
      const url = URL.createObjectURL(new Blob([this.store.csv()], { type: 'text/csv' }));
      const l = document.createElement('a');
      l.href = url;
      l.download = `nine-clouds-${new Date().toISOString().slice(0, 10)}.csv`;
      l.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return;
    } else if (what === 'wipe') {
      void this.store.clear();
      this.bus.send({ t: 'board', sky: this.sky.id, me: null });
    }
    this.crew(true);
  }

  /** Opens the board, right on the second screen where the browser can do that. */
  openBoard(): void {
    const u = new URL(location.href);
    u.search = '?board';
    u.hash = '';
    const open = (where: string): void => this.bus.link(window.open(u.href, 'nine-clouds-board', `popup,${where}`));
    const w = window as Window & { getScreenDetails?: () => Promise<{ screens: ScreenBox[]; currentScreen: ScreenBox }> };
    if (w.getScreenDetails && (screen as Screen & { isExtended?: boolean }).isExtended) {
      w.getScreenDetails()
        .then((d) => {
          const s = d.screens.find((q) => q !== d.currentScreen) ?? d.currentScreen;
          open(`left=${s.availLeft},top=${s.availTop},width=${s.availWidth},height=${s.availHeight}`);
        })
        .catch(() => open('width=1280,height=720'));
    } else open('width=1280,height=720');
  }

  /* Frame */

  frame(now: number): void {
    const ms = this.last ? now - this.last : 16.7;
    this.last = now;
    if (this.lost) return;
    this.pace.frame(ms);
    this.sound.tick();
    const t0 = this.probe.on ? performance.now() : 0;
    this.advance(Math.min(0.1, ms / 1000) * this.opts.speed);
    this.draw();
    if (this.probe.on) this.measure(t0);
  }

  private measure(t0: number): void {
    const p = this.probe;
    const t = performance.now();
    p.script.push(t - t0);
    if (p.tapAt) p.delay.push(t - p.tapAt);
    p.tapAt = 0;
  }

  /** Moves the whole game forward by `dt` seconds. Drawing is separate, so tests can run ahead. */
  advance(dt: number): void {
    this.time += dt;
    this.phaseT += dt;
    this.ui.tick(dt);
    this.desk.use(this.boardOpen ? '' : this.store.settings.camera);
    this.desk.tick(dt);
    /* The strip takes the lower edge between two flights, so the picture moves up a little. */
    const safe = this.view.safe;
    safe.h += ((this.desk.looking ? 1 - this.desk.share : 1) - safe.h) * Math.min(1, dt * 6);
    if (this.crewHold) {
      this.crewHold += dt;
      if (this.crewHold > 1.2) {
        this.crewHold = 0;
        this.crew(true);
      }
    }
    const w = this.wipe;
    if (w.t < 1 || w.then) {
      w.t += dt / 0.85;
      if (w.t >= 0.45 && w.then) {
        const f = w.then;
        w.then = null;
        f();
      }
    }
    if (this.ui.crewOpen) return;
    switch (this.phase) {
      case 'title':
        this.camX = this.stage.titleX;
        if (this.handoff) {
          if (this.phaseT > IDLE_RESULT * this.opts.idle) this.toTitle(true);
        } else if (this.phaseT > TITLE_SECONDS) this.through(() => this.enterDemo());
        break;
      case 'demo':
        this.runDemo(dt);
        break;
      case 'showranks':
        this.n += dt / DT;
        if (this.phaseT > RANKS_SECONDS) this.through(() => this.enterTitle());
        break;
      case 'play':
        this.fly(dt);
        break;
      case 'outro':
        this.n += dt / DT;
        this.camX = this.camFrom + (this.stage.homeX - this.camFrom) * smooth(0.45, 2.1, this.phaseT);
        this.think(4);
        if (this.phaseT > (this.camFrom > this.stage.homeX - 400 ? 1.0 : 2.2)) this.enterResult();
        break;
      case 'result':
        if (this.clip) {
          const c = this.clip;
          c.elapsed += dt;
          const progress = c.elapsed / ((c.data.to - c.data.from) * DT);
          this.ui.clipTime(Math.min(1, progress));
          if (progress >= 1) {
            if (c.after) this.closeClip();
            else this.switchClip(true);
          }
          break;
        }
        this.n += dt / DT;
        this.idleFor += dt;
        if (this.idleFor > (this.run!.taps.length ? IDLE_RESULT : IDLE_EMPTY) * this.opts.idle) this.abandon();
        break;
      case 'ranks':
        this.n += dt / DT;
        this.idleFor += dt;
        if (this.idleFor <= (this.hasCode ? IDLE_CODE : IDLE_RANKS) * this.opts.idle) break;
        /* In the queue it can take a while until the camera is free. */
        if (this.guest) this.sound.rest();
        else this.toTitle(true);
        break;
    }
  }

  private runDemo(dt: number): void {
    const d = this.demo!;
    this.n += dt / DT;
    if (this.captionT > 0 && (this.captionT -= dt) <= 0) this.ui.say('');
    while (d.run.tick < this.n && !d.run.ended) {
      this.stepDemo(d);
      for (const e of d.run.events) this.demoEvent(e);
    }
    this.camX = this.stage.cameraAt(this.n);
    if ((this.n > d.until || d.run.ended) && !this.wipe.then) this.through(() => (d.board === 2 || this.store.count(this.sky.id) > 0 ? this.enterShowRanks() : this.enterTitle()));
  }

  private demoEvent(e: RunEvent): void {
    if (e.type === 'grounded') this.say('Light grounds a glider', 2.4);
    else if (e.type === 'stop' && e.count === 1 && this.captionT <= 0) this.say('A cloud stops the light', 2.2);
    else if (e.type === 'stop' && e.count === 2) this.say('One cloud, two lights', 2.4);
  }

  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private captionT = 0;
  private hot = false;
  private doublePop = -1;
  private freeze = 0;
  private points = 0;

  private say(text: string, seconds: number): void {
    this.ui.say(text);
    this.captionT = seconds;
  }

  private fly(dt: number): void {
    const run = this.run!;
    const f = this.sky.field;
    /*
     * Nobody reads instructions at a booth. If the first light is about to strike and nothing is
     * there to stop it, the world nearly stands still and waits for a tap, a few seconds at most.
     */
    let scale = tempo(f, this.n);
    if (this.marking && this.n > this.mark.until - 34 && this.hold < 4.2) {
      this.hold += dt;
      scale = 0.05;
    }
    this.slow += (scale - this.slow) * Math.min(1, dt * 9);
    if (scale === 1 && Math.abs(this.slow - 1) < 0.03) this.slow = 1;
    /* A blink of stillness when a glider goes down or a cloud catches three. */
    this.freeze = Math.max(0, this.freeze - dt);
    this.n += (dt / DT) * this.slow * (this.freeze > 0 ? 0.12 : 1);
    while (run.tick < Math.floor(this.n) && !run.ended) {
      this.auto?.(run);
      run.step();
      this.track(run);
      for (const e of run.events) this.onEvent(e);
    }
    this.camX = this.stage.titleX + (this.stage.cameraAt(this.n) - this.stage.titleX) * smooth(-0.15, 1.15, this.phaseT);
    const total = run.score().total;
    this.points += (total - this.points) * Math.min(1, dt * 11);
    if (Math.abs(total - this.points) < 3) this.points = total;
    if (this.race) this.ui.race.show(this.race.ghost.gap(run));
    this.ui.hud(CLOUDS - run.cloudsLeft, run.status, this.race ? total : Math.round(this.points));
    let worst = 0;
    for (let i = 0; i < SQUAD; i++) if (run.litBy[i]! >= 0 && run.light[i]! > worst) worst = run.light[i]!;
    this.sound.danger(worst);
    this.guide(dt);
    if (this.time - this.lastClock > 0.1) {
      this.lastClock = this.time;
      this.bus.send({ t: 'clock', flight: this.flightId, tick: run.tick, rate: this.slow });
    }
    if (run.ended) this.finish();
  }

  /** The mark for the first light: there as long as tapping it helps and nothing else has helped yet. */
  private get marking(): boolean {
    const run = this.run!;
    return this.lesson && !this.safe && run.cloudsLeft > 0 && run.flyingCount === SQUAD && this.n >= this.mark.from && this.n < this.mark.until;
  }

  /** The words of the first flight. Later flights are silent. */
  private guide(dt: number): void {
    if (this.sayFor > 0 && (this.sayFor -= dt) <= 0) this.ui.hint('');
    if (this.marking) {
      const [x, y] = this.view.toScreen(this.mark.x, this.mark.y);
      const k = innerWidth / this.canvas.width;
      this.ui.here({ x: x * k, y: y * k, r: cloudRadius(0) * this.view.scale * k });
      this.ui.hint('Tap to block the beam. Keep all five flying.');
    } else {
      this.ui.here(null);
      if (this.sayFor <= 0) this.ui.hint('');
    }
  }

  private tell(text: string, seconds: number): void {
    this.ui.hint(text);
    this.sayFor = seconds;
  }

  private onEvent(e: RunEvent): void {
    const run = this.run!;
    const pop = (x: number, y: number, a: string, b = '', gold = false, offset = 0): number => {
      const [px, py] = this.view.toScreen(x, y);
      const k = innerWidth / this.canvas.width;
      const dy = offset * this.view.scale * k;
      const above = py * k - dy > Math.min(innerWidth, innerHeight) * 0.18;
      return this.ui.pop(px * k, py * k + (above ? -dy : dy), a, b, gold);
    };
    if (e.type === 'cloud') {
      this.sound.cloud(e.cloud === CLOUDS - 1);
      const c = run.clouds[e.cloud]!;
      if (!this.hot && c.life < cloudLife(c.nth) * 0.62) {
        this.hot = true;
        pop(c.x, c.y - 50, 'Too hot', 'Lamps burn clouds away');
      }
      /* Whoever has stopped the first light once does not need the mark again. */
      if (this.lesson && !this.safe) this.safe = this.taught = settled(run, this.mark.lamp);
      this.bus.send({ t: 'tap', flight: this.flightId, tap: run.taps[e.cloud]!, nth: e.cloud });
    } else if (e.type === 'stop') {
      this.sound.stop(e.count);
      const c = run.clouds[e.cloud]!;
      if (this.lesson && e.lamp === this.mark.lamp && e.count === 1 && run.flyingCount === SQUAD) {
        const left = run.cloudsLeft;
        if (left) this.tell(`${COUNT[left]} ${left === 1 ? 'cloud' : 'clouds'} left. You pick the spots now.`, 3);
      }
      /* Say what happened the first time, then get shorter. */
      const known = run.clouds.filter((q) => q.stopped >= 2).length > 1;
      if (e.count === 2) this.doublePop = pop(c.x, c.y, `+${PTS_LINING}`, known ? 'Double' : 'Two lights, one cloud', false, 150);
      else if (e.count === 3) {
        this.ui.unpop(this.doublePop);
        pop(c.x, c.y, `+${PTS_LINING_3}`, 'Triple!', true, 150);
        this.freeze = 0.16;
      }
    } else if (e.type === 'close') {
      this.sound.close();
      const c = run.clouds[e.cloud]!;
      pop(c.x, c.y + 60, `+${PTS_CLOSE}`, 'Close call');
    } else if (e.type === 'grounded') {
      this.sound.grounded();
      if (!this.calm) this.stage.shake = 9;
      this.freeze = 0.11;
      if (this.lesson && run.flyingCount === SQUAD - 1) this.tell('Light grounds a glider. Stop it with a cloud.', 3);
    } else if (e.type === 'home') {
      this.sound.home(e.nth);
    } else if (e.type === 'board' && e.board < 2) {
      this.sound.cleared(e.flying);
      this.sound.play(e.board === 0 ? 'sky2' : 'sky3');
      const lead = run.status.findIndex((q) => q === 0);
      const at = lead * this.sky.field.ticks + run.tick;
      const [a, b] = [this.sky.field.gx[at]! + 60, this.sky.field.gy[at]! - 120];
      pop(a, b, `+${(e.flying * PTS_SKY).toLocaleString('en-US')}`, e.flying === SQUAD ? 'All five through' : `${e.flying} of ${SQUAD} through`, e.flying === SQUAD);
      const lights = this.sky.boards[e.board + 1]!.lamps.length;
      this.ui.banner(e.board === 0 ? 'Twilight' : 'Dawn', `${COUNT[lights]} lights ahead`);
    }
  }

  /** Use the same scenery and light model. The ring marks only the cloud in the tip. */
  private drawClip(): void {
    const { data, after, elapsed } = this.clip!;
    const { tape, mark } = after ? data.changed : data.original;
    const n = data.from + elapsed / DT;
    const run = tape.at(n);
    const st = this.stage;
    const cam = st.cameraAt(Math.max(n, 141));
    st.liningAt.clear();
    for (const [cloud, tick] of tape.linings) st.liningAt.set(cloud, tick);
    st.begin(this.time, cam);
    st.lamps(n, run, this.time, 0);
    st.route(n, this.time, 1);
    st.squad(run, n, this.time, null);
    st.clouds(run, n);
    st.home(run, this.time, n);
    const focus = mark ?? data.target;
    const age = (n - focus.tick) * DT;
    if (age >= -1 && age < 0.3) {
      const strength = 0.6 + 0.4 * (1 - Math.abs(age));
      st.press(focus.x, focus.y, cloudRadius(tape.taps.indexOf(focus)), strength, this.time);
    }
    st.frame.whiteout = 0;
    st.frame.exposure = 1;
    st.end();
  }

  draw(): void {
    if (this.clip) return this.drawClip();
    const st = this.stage;
    const t = this.time;
    st.begin(t, this.camX);
    const run = this.phase === 'demo' ? (this.demo?.run ?? null) : this.run;
    const onTitle = this.camX < this.stage.titleX + 1500;
    const since = this.phase === 'play' ? this.phaseT : 9;
    st.lamps(this.phase === 'title' ? -900 : this.n, run, t, onTitle ? 1 - smooth(0.2, 0.9, this.phase === 'play' ? this.phaseT : 0) : 0, since);
    if (onTitle && this.phase !== 'demo') {
      const gone = this.phase === 'play' ? smooth(0, 1.0, this.phaseT) : 0;
      if (gone < 1) st.letters(gone * 1.1, 1 - smooth(0.6, 1, gone));
    }
    if (this.phase === 'title') {
      st.titleSquad(t);
    } else if (run) {
      if (this.phase === 'play' || this.phase === 'demo') st.route(this.n, t, this.phase === 'play' ? smooth(0.5, 1.3, this.phaseT) : 1);
      const join = this.phase === 'play' && this.phaseT < 1.2 ? { titleTime: this.joinTime + this.phaseT * 0.5, amount: smooth(0, 1.2, this.phaseT) } : null;
      st.squad(run, this.n, t, join, smooth(1.1, 1.8, since));
      st.clouds(run, this.n);
    }
    if (this.phase !== 'title') st.home(this.phase === 'demo' ? null : run, t, this.n);
    if (this.phase === 'play') this.drawCursor();
    if (this.phase === 'demo') this.drawHand();
    const w = this.wipe;
    st.frame.whiteout = w.t < 1 || w.then ? (w.t < 0.45 ? smooth(0, 0.42, w.t) : 1 - smooth(0.5, 1, w.t)) : 0;
    const k = this.phase === 'result' || this.phase === 'ranks' || this.phase === 'showranks' ? 0.86 : 1;
    this.dim += (k - this.dim) * 0.07;
    st.frame.exposure = this.dim;
    st.end();
  }

  private drawCursor(): void {
    const run = this.run!;
    const p = this.pointer;
    const left = run.cloudsLeft;
    const touch = p.kind !== 'mouse';
    const f = this.sky.field;
    /* No ring before the start and none once the last light is behind the squad. */
    const useful = this.n >= f.open && this.n < f.enter[f.boards.length]! - 60;
    const want = p.seen && left > 0 && useful && (!touch || p.down) ? 1 : 0;
    p.show += (want - p.show) * 0.35;
    if (this.marking) this.stage.press(this.mark.x, this.mark.y, cloudRadius(0), 0.35 + 0.65 * Math.abs(Math.sin(this.time * 2.6)), this.time);
    if (p.show < 0.02) return;
    const nth = CLOUDS - left;
    const [x, y] = this.view.toWorld(p.x, p.y);
    const heat = 1 - (heatFactor(nearestLamp(f, x, y)) - HEAT_LIFE) / (1 - HEAT_LIFE);
    const radius = cloudRadius(nth);
    const cuts = this.stage.lightsThrough(x, y, radius * 0.72);
    this.stage.cursor({ x, y, radius, strength: p.show, heat, ninth: nth === CLOUDS - 1, cuts }, this.time);
  }

  private drawHand(): void {
    const d = this.demo!;
    const t = d.taps[d.next];
    const lead = 95;
    if (t && t.tick - this.n < lead) this.stage.press(t.x, t.y, cloudRadius(d.next), 1 - (t.tick - this.n) / lead, this.time);
  }
}
