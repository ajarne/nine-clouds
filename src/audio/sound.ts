/**
 * Every sound is synthesised here, nothing is loaded.
 *
 * Music and effects share one key (D major, pentatonic on top), so a cloud that stops a light adds
 * a note to the music instead of fighting it. All methods take an explicit time, which lets the
 * same code render a flight faster than real time into a file.
 */

const SCALE = [0, 2, 4, 7, 9] as const; // D E F# A B
const ROOT = 293.66; // D4

/** Frequency of step n of the pentatonic scale; negative steps go down. */
function note(n: number): number {
  const oct = Math.floor(n / 5);
  return ROOT * Math.pow(2, oct + SCALE[n - oct * 5]! / 12);
}

const semi = (n: number): number => ROOT * Math.pow(2, n / 12);

/** Four bars, in semitones from D: Dmaj9, Bm11, Gmaj9, A6sus. */
const CHORDS = [
  { bass: -24, pad: [-12, -5, 4, 11], arp: [0, 4, 7, 11, 14, 11, 7, 4] },
  { bass: -27, pad: [-15, -8, 2, 9], arp: [-3, 2, 4, 9, 14, 9, 4, 2] },
  { bass: -31, pad: [-19, -12, -3, 6], arp: [-5, -1, 2, 6, 9, 6, 2, -1] },
  { bass: -29, pad: [-17, -10, 0, 7], arp: [-5, 0, 2, 7, 9, 7, 2, 0] },
] as const;

const BEAT = 60 / 96;
const STEP = BEAT / 2;

export type Scene = 'title' | 'sky1' | 'sky2' | 'sky3' | 'home' | 'off';

interface Voice {
  osc: OscillatorNode[];
  gain: GainNode;
}

export class Sound {
  ctx: BaseAudioContext | null = null;
  /** Voices sounding right now; the soak test checks that it returns to zero. */
  voices = 0;
  private master!: GainNode;
  private fx!: GainNode;
  private music!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private alarm: Voice | null = null;
  private alarmLp: BiquadFilterNode | null = null;
  private level = 0.8;
  private scene: Scene = 'title';
  private nextStep = 0;
  private step = 0;

  /** Browsers only allow sound after a touch; call this from the first one. */
  unlock(): void {
    if (!this.ctx) {
      const C = window.AudioContext;
      if (!C) return;
      this.attach(new C({ latencyHint: 'interactive' }));
    }
    const c = this.ctx as AudioContext;
    if (c.state === 'suspended') void c.resume();
  }

  /** Silence while nobody can see the game, e.g. in a hidden tab. */
  sleep(on: boolean): void {
    const c = this.ctx as AudioContext | null;
    if (!c) return;
    if (on) {
      this.danger(0);
      void c.suspend();
    } else void c.resume();
  }

  /** A phone that waits in a queue with its code on the screen needs no music. The next tap brings it back. */
  rest(): void {
    if ((this.ctx as AudioContext | null)?.state === 'running') this.sleep(true);
  }

  attach(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -8;
    limit.knee.value = 6;
    limit.ratio.value = 12;
    limit.attack.value = 0.002;
    limit.release.value = 0.14;
    this.master = ctx.createGain();
    this.master.gain.value = this.level;
    this.master.connect(limit).connect(ctx.destination);
    this.fx = ctx.createGain();
    this.fx.gain.value = 1;
    this.fx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 1.15;
    this.music.connect(this.master);

    const len = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    let seed = 1;
    const rnd = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) | 0;
      return (seed >>> 8) / 8388608 - 1;
    };
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const k = 0.55 - 0.45 * t;
        lp += (rnd() - lp) * k;
        d[i] = lp * Math.pow(1 - t, 2.6) * (i < 500 ? i / 500 : 1);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    this.wet.connect(conv).connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = rnd();
    this.nextStep = ctx.currentTime + 0.1;
  }

  volume(v: number): void {
    this.level = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  private get now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /* Building blocks */

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    t: number,
    attack: number,
    len: number,
    gain: number,
    out: AudioNode,
    send = 0,
    cutoff = 0,
  ): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + len);
    let tail: AudioNode = g;
    if (cutoff) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cutoff;
      g.connect(lp);
      tail = lp;
    }
    o.connect(g);
    tail.connect(out);
    if (send) {
      const s = c.createGain();
      s.gain.value = send;
      tail.connect(s).connect(this.wet);
    }
    this.voices++;
    o.onended = () => {
      this.voices--;
    };
    o.start(t);
    o.stop(t + attack + len + 0.05);
  }

  private hiss(t: number, len: number, gain: number, f0: number, f1: number, q: number, type: BiquadFilterType, out: AudioNode, attack = 0.005, send = 0): void {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const b = c.createBiquadFilter();
    b.type = type;
    b.Q.value = q;
    b.frequency.setValueAtTime(f0, t);
    b.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(b).connect(g).connect(out);
    if (send) {
      const w = c.createGain();
      w.gain.value = send;
      g.connect(w).connect(this.wet);
    }
    this.voices++;
    s.onended = () => {
      this.voices--;
    };
    s.start(t, (t * 0.37) % 0.9);
    s.stop(t + len + 0.05);
  }

  /** A soft bell: two partials that are not quite in tune. */
  private bell(f: number, t: number, gain: number, len = 1.1): void {
    this.tone('sine', f, f, t, 0.004, len, gain, this.fx, 0.55);
    this.tone('sine', f * 2.006, f * 2.006, t, 0.003, len * 0.5, gain * 0.35, this.fx, 0.4);
    this.tone('triangle', f * 3.01, f * 3.01, t, 0.002, len * 0.18, gain * 0.16, this.fx, 0.2);
  }

  /* Effects */

  /** A cloud opens: a breath of air with a soft body under it. */
  cloud(ninth: boolean, t = this.now): void {
    if (!this.ctx) return;
    const k = ninth ? 0.62 : 1;
    this.hiss(t, ninth ? 0.9 : 0.5, 0.5, 1500 * k, 260 * k, 0.9, 'bandpass', this.fx, 0.012, 0.35);
    this.hiss(t, ninth ? 0.5 : 0.26, 0.2, 5200 * k, 1200 * k, 0.5, 'lowpass', this.fx, 0.008);
    this.tone('sine', 190 * k, 58 * k, t, 0.006, ninth ? 0.55 : 0.3, 0.6, this.fx);
    if (ninth) {
      this.bell(note(0), t + 0.04, 0.13, 1.8);
      this.bell(note(3), t + 0.1, 0.11, 1.8);
    }
  }

  /** A light is stopped; every further light on the same cloud goes one step higher. */
  stop(count: number, t = this.now): void {
    if (!this.ctx) return;
    if (count === 1) this.bell(note(5), t, 0.1, 0.7);
    else if (count === 2) {
      this.bell(note(7), t, 0.16);
      this.bell(note(9), t + 0.07, 0.15);
    } else {
      [8, 10, 12, 14].forEach((n, i) => this.bell(note(n), t + i * 0.06, 0.17, 1.4));
      this.hiss(t, 0.8, 0.07, 5000, 10500, 0.6, 'highpass', this.fx, 0.1, 0.4);
    }
  }

  close(t = this.now): void {
    if (!this.ctx) return;
    this.tone('triangle', 520, 1320, t, 0.005, 0.16, 0.16, this.fx, 0.3);
    this.bell(note(11), t + 0.08, 0.1, 0.6);
  }

  /** How badly the squad is lit right now, 0..1. A nervous tone that climbs. */
  danger(x: number, t = this.now): void {
    const c = this.ctx;
    if (!c) return;
    if (!this.alarm) {
      if (x <= 0) return;
      const gain = c.createGain();
      gain.gain.value = 0;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      const osc = [0, 7.02].map((d, i) => {
        const o = c.createOscillator();
        o.type = i ? 'triangle' : 'sawtooth';
        o.frequency.value = semi(-12 + d);
        o.connect(lp);
        o.start(t);
        return o;
      });
      lp.connect(gain).connect(this.fx);
      this.alarm = { osc, gain };
      this.alarmLp = lp;
    }
    const a = this.alarm;
    a.gain.gain.setTargetAtTime(x > 0 ? 0.035 + 0.12 * x : 0, t, x > 0 ? 0.02 : 0.05);
    a.osc.forEach((o, i) => o.frequency.setTargetAtTime(semi((i ? -5 : -12) + 13 * x), t, 0.03));
    this.alarmLp!.frequency.setTargetAtTime(500 + 2600 * x, t, 0.03);
  }

  /** A glider is lost: paper flutters down, the tune drops with it. */
  grounded(t = this.now): void {
    const c = this.ctx;
    if (!c) return;
    this.tone('triangle', semi(9), semi(-15), t, 0.005, 0.62, 0.3, this.fx, 0.4, 1800);
    this.tone('sine', semi(2), semi(-22), t + 0.02, 0.005, 0.7, 0.26, this.fx, 0.2);
    for (let i = 0; i < 7; i++) this.hiss(t + 0.06 + i * 0.075, 0.06, 0.13 * (1 - i / 9), 2600 - i * 210, 1400, 1.2, 'bandpass', this.fx, 0.006, 0.2);
    this.tone('sine', 95, 40, t, 0.004, 0.4, 0.5, this.fx);
  }

  /** The squad has left a sky behind. */
  cleared(flying: number, t = this.now): void {
    if (!this.ctx) return;
    for (let i = 0; i < Math.max(2, flying); i++) this.bell(note(2 + i * 2), t + i * 0.09, 0.12, 1.5);
  }

  home(nth: number, t = this.now): void {
    if (!this.ctx) return;
    this.bell(note(4 + nth), t, 0.2, 1.6);
    this.tone('sine', 150, 70, t, 0.005, 0.16, 0.3, this.fx);
  }

  start(t = this.now): void {
    if (!this.ctx) return;
    this.hiss(t, 1.5, 0.28, 380, 2600, 0.7, 'bandpass', this.fx, 0.5, 0.4);
    [0, 3, 5].forEach((n, i) => this.bell(note(n), t + i * 0.1, 0.14, 1.6));
  }

  key(t = this.now): void {
    if (this.ctx) this.tone('sine', 1180, 900, t, 0.002, 0.05, 0.12, this.fx);
  }

  line(i: number, t = this.now): void {
    if (this.ctx) this.tone('triangle', note(3 + (i % 5)), note(3 + (i % 5)), t, 0.003, 0.12, 0.08, this.fx, 0.1);
  }

  rung(i: number, t = this.now): void {
    if (!this.ctx) return;
    this.bell(note(i + (i === 8 ? 2 : 0)), t, 0.13, i === 8 ? 2 : 0.8);
  }

  verdict(cloud: number, t = this.now): void {
    if (!this.ctx) return;
    const top = cloud === 9 ? [5, 7, 9, 10, 12, 14, 15] : cloud >= 5 ? [5, 7, 9, 10] : [5, 7];
    top.forEach((n, i) => this.bell(note(n), t + i * 0.085, 0.13, 1.9));
  }

  /* Music */

  play(s: Scene): void {
    if (s !== this.scene && (s === 'title' || s === 'sky1')) this.step = 0;
    this.scene = s;
  }

  /** Call once per frame: writes the next fraction of a second of music. */
  tick(t = this.now, ahead = 0.18): void {
    if (!this.ctx) return;
    if (this.nextStep < t - 0.3) this.nextStep = t + 0.02;
    while (this.nextStep < t + ahead) {
      this.compose(this.nextStep);
      this.nextStep += STEP;
      this.step++;
    }
  }

  private compose(t: number): void {
    const s = this.scene;
    if (s === 'off') return;
    const bar = Math.floor(this.step / 8);
    const beat = this.step % 8;
    const ch = CHORDS[bar % 4]!;
    const lift = s === 'sky3' ? 2 : s === 'sky2' ? 1 : s === 'sky1' ? 0 : -1;

    if (beat === 0) {
      const g = s === 'home' ? 0.05 : 0.042;
      ch.pad.forEach((n, i) => {
        this.tone('sawtooth', semi(n) * (1 + i * 0.0012), semi(n), t, 0.9, 2.7, g, this.music, 0.35, 620 + 220 * Math.max(0, lift));
        this.tone('triangle', semi(n + 12), semi(n + 12), t + 0.02, 1.1, 2.4, g * 0.6, this.music, 0.4);
      });
    }
    if (lift < 0) {
      /* Title and home: a few notes, far apart. */
      if (beat === 0 || beat === 3 || beat === 6) this.pluck(semi(ch.arp[(beat + bar) % 8]! + 12), t, 0.07);
      return;
    }
    this.pluck(semi(ch.arp[beat]!), t, 0.085 + 0.015 * lift);
    if (lift >= 1 && beat % 2 === 0) this.tone('triangle', semi(ch.bass), semi(ch.bass), t, 0.01, 0.34, 0.26, this.music, 0, 420);
    if (lift === 0 && (beat === 0 || beat === 5)) this.tone('triangle', semi(ch.bass), semi(ch.bass), t, 0.012, 0.6, 0.22, this.music, 0, 360);
    if (lift >= 1) this.hiss(t, 0.05, beat % 2 ? 0.05 : 0.025, 7000, 6500, 0.7, 'highpass', this.music);
    if (beat % 4 === 0 && lift >= 1) this.tone('sine', 120, 44, t, 0.004, 0.2, 0.42, this.music);
    if (lift === 2) {
      this.pluck(semi(ch.arp[(beat + 2) % 8]! + 12), t + STEP / 2, 0.055);
      if (beat % 4 === 2) this.hiss(t, 0.13, 0.10, 2200, 1500, 0.8, 'bandpass', this.music, 0.003, 0.15);
    }
  }

  private pluck(f: number, t: number, gain: number): void {
    this.tone('triangle', f, f, t, 0.006, 0.42, gain, this.music, 0.38, 2400);
    this.tone('sine', f * 2, f * 2, t, 0.004, 0.2, gain * 0.35, this.music, 0.2);
  }
}
