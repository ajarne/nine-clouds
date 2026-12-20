/**
 * Runs inside the page. Drives the game and every CSS or script animation from one virtual clock,
 * so that pictures and films show exactly what a player sees at full speed, however slow the
 * machine is. Needs the page to be opened with ?manual.
 */
export const STEPPER = `(() => {
  const seen = new WeakMap();
  let now = 0;
  window.__clock = () => now;
  window.__step = (dt, draw = true) => {
    now += dt;
    nine.advance(dt);
    if (draw) nine.draw();
    else if (nine.view) {
      const c = document.getElementById('sky');
      nine.view.resize(c.width, c.height);
      nine.view.camX = nine.camX ?? nine.view.camX;
      nine.view.update();
    }
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) { seen.set(a, now); a.pause(); }
      const t = (now - seen.get(a)) * 1000;
      const end = a.effect.getComputedTiming().endTime;
      if (t >= end) a.finish(); else a.currentTime = t;
    }
  };
  window.__taps = [];
  /* The pointer travels to the next tap, rests, and taps on the right tick. */
  window.__pilot = (dt) => {
    const t = window.__taps;
    if (nine.phase !== 'play') return;
    while (t.length && t[0].tick <= nine.n + 4) {
      const [x, y] = nine.view.toScreen(t[0].x, t[0].y);
      Object.assign(nine.pointer, { x, y, seen: true });
      nine.place(t[0].x, t[0].y);
      t.shift();
      window.__rest = 0.35;
    }
    window.__rest = Math.max(0, (window.__rest ?? 0) - dt);
    if (t.length && !window.__rest) {
      const [x, y] = nine.view.toScreen(t[0].x, t[0].y);
      const p = nine.pointer;
      if (!p.seen) Object.assign(p, { x: nine.view.width / 2, y: nine.view.height / 2, seen: true });
      const on = x > 0 && x < nine.view.width;
      const k = on ? 1 - Math.exp(-dt * 4.2) : 0;
      p.x += (x - p.x) * k;
      p.y += (y - p.y) * k;
    }
  };
  /* Advance until a condition holds, at most 'limit' seconds; draws only the last frame. */
  window.__until = (test, limit = 90, dt = 1 / 60) => {
    for (let t = 0; t < limit; t += dt) {
      window.__pilot(dt);
      window.__step(dt, false);
      if (test()) return true;
    }
    return false;
  };
})()`;

/** Notes down every sound the game asks for, on the virtual clock, instead of playing it. */
export const LISTEN = `(() => {
  window.__score = [];
  for (const m of ['cloud', 'stop', 'close', 'danger', 'grounded', 'cleared', 'home', 'start', 'key', 'line', 'rung', 'verdict', 'play']) {
    nine.sound[m] = (...a) => { window.__score.push([window.__clock(), m, a]); };
  }
  window.__score.push([0, 'play', ['title']]);
})()`;

/** Plays those notes into an offline context with the game's own synthesiser; returns 16-bit stereo, base64. */
export const PERFORM = `(async (seconds) => {
  const s = new nine.sound.constructor();
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(rate * seconds), rate);
  s.attach(ctx);
  const notes = window.__score;
  let k = 0;
  for (let t = 0; t < seconds; t += 0.05) {
    while (k < notes.length && notes[k][0] <= t) {
      const [at, m, a] = notes[k++];
      if (m === 'play') s.play(a[0]); else s[m](...a, at);
    }
    s.tick(t, 0.05);
  }
  const buf = await ctx.startRendering();
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const pcm = new Int16Array(L.length * 2);
  for (let i = 0; i < L.length; i++) {
    const fade = Math.min(1, (L.length - i) / rate);
    pcm[i * 2] = Math.max(-1, Math.min(1, L[i] * fade)) * 32767;
    pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i] * fade)) * 32767;
  }
  let out = '';
  const u8 = new Uint8Array(pcm.buffer);
  for (let i = 0; i < u8.length; i += 32768) out += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
  return btoa(out);
})`;
