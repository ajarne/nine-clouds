/** Uses the built game the way visitors do: finger, mouse, keyboard, and nobody at all. usage: e2e.ts [words in the name of a check] */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import type { CDPSession, Page } from 'playwright-core';
import { encode } from '../src/store/share.ts';
import { GAME, launch } from './browser.ts';
import { STEPPER } from './stepper.ts';
import { CAMERA, checkLayouts } from './layout.ts';

const url = GAME;
const b = await launch(CAMERA);
let passed = 0;
const errors: string[] = [];
const only = process.argv[2] ?? '';
async function check(name: string, fn: () => Promise<void>): Promise<void> {
  if (!name.includes(only)) return;
  try {
    await fn();
    passed++;
    console.log(`ok    ${name}`);
  } catch (e) {
    process.exitCode = 1;
    console.log(`FAIL  ${name}\n      ${String((e as Error).message).split('\n').slice(0, 6).join('\n      ')}`);
  }
}
async function open(opts: { touch?: boolean; w?: number; h?: number; query?: string }): Promise<{ page: Page; cdp: CDPSession }> {
  const ctx = await b.newContext({ viewport: { width: opts.w ?? 640, height: opts.h ?? 360 }, hasTouch: !!opts.touch });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 300)));
  await page.goto(`${url}?q=0&dpr=1${opts.query ?? ''}`);
  await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
  return { page, cdp: await ctx.newCDPSession(page) };
}
const phase = (page: Page, p: string, ms = 30000): Promise<unknown> => page.waitForFunction(`nine.phase === '${p}'`, undefined, { timeout: ms });
// Slow renderers can take longer than wall time to finish the opening flight.
const readyToPlace = (page: Page): Promise<unknown> =>
  page.waitForFunction("nine.phase === 'play' && nine.run.tick >= nine.run.field.open", undefined, { timeout: 30000 });
const num = async (page: Page, s: string): Promise<number> => (await page.evaluate(s)) as number;

await check('one tap with a finger starts the flight', async () => {
  const { page } = await open({ touch: true });
  await page.touchscreen.tap(320, 200);
  await phase(page, 'play', 3000);
  assert.equal(await num(page, 'nine.run.cloudsLeft'), 9, 'the starting tap must not cost a cloud');
  await page.context().close();
});

await check('a finger aims while it is down and the cloud opens where it lifts', async () => {
  const { page, cdp } = await open({ touch: true });
  await page.touchscreen.tap(320, 200);
  await readyToPlace(page);
  const touch = (type: string, x: number, y: number): Promise<unknown> => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] } as never);
  await touch('touchStart', 200, 120);
  await page.waitForFunction('nine.pointer.down');
  assert.equal(await num(page, 'nine.run.cloudsLeft'), 9, 'nothing opens before the finger lifts');
  await touch('touchMove', 300, 150);
  await touch('touchMove', 400, 180);
  await page.waitForTimeout(60);
  // The camera can move between release and the next simulation tick.
  await page.evaluate("addEventListener('pointerup', () => { window.worldAtLift = nine.view.toWorld(400, 180); }, { once: true })");
  await touch('touchEnd', 400, 180);
  await page.waitForFunction('nine.run.clouds.length === 1', undefined, { timeout: 2000 });
  const c = (await page.evaluate('nine.run.clouds[0]')) as { x: number; y: number };
  const w = (await page.evaluate('window.worldAtLift')) as [number, number];
  assert.ok(Math.hypot(c.x - w[0], c.y - w[1]) < 6, `cloud at ${c.x},${c.y}, finger at ${w}`);
  await page.context().close();
});

await check('mouse: left click places at once, right click does nothing, nine is the end', async () => {
  const { page } = await open({});
  await page.mouse.click(320, 200);
  await readyToPlace(page);
  await page.mouse.click(300, 200, { button: 'right' });
  await page.waitForTimeout(120);
  assert.equal(await num(page, 'nine.run.cloudsLeft'), 9);
  for (let i = 0; i < 12; i++) {
    await page.mouse.click(80 + i * 40, 120 + (i % 3) * 40);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(150);
  assert.equal(await num(page, 'nine.run.clouds.length'), 9);
  assert.equal(await num(page, 'nine.run.cloudsLeft'), 0);
  await page.context().close();
});

await check('portrait: the board turns and taps land where they should', async () => {
  const { page } = await open({ touch: true, w: 360, h: 640 });
  await page.touchscreen.tap(180, 300);
  await readyToPlace(page);
  assert.equal(await page.evaluate('nine.view.turned'), true);
  await page.touchscreen.tap(180, 560);
  await page.waitForFunction('nine.run.clouds.length === 1', undefined, { timeout: 2000 });
  const c = (await page.evaluate('nine.run.clouds[0]')) as { x: number; y: number };
  assert.ok(c.x < 500 && Math.abs(c.y - 450) < 12, `low on the screen is early on the path: ${c.x},${c.y}`);
  await page.context().close();
});

await check('bad names are refused, good ones are saved and ranked', async () => {
  const { page } = await open({ query: '&speed=14&idle=99' });
  await page.mouse.click(320, 200);
  await phase(page, 'result', 60000);
  await page.click('.tag');
  for (const k of 'FUCK') await page.click(`.keys [data-k="${k}"]`);
  await page.click('.keys [data-k="ok"]');
  assert.match((await page.textContent('.why')) ?? '', /Not on this board/);
  assert.equal(await num(page, 'nine.store.flights.length'), 0);
  for (let i = 0; i < 4; i++) await page.click('.keys [data-k="back"]');
  await page.keyboard.type('Zoe 9');
  await page.keyboard.press('Enter');
  await phase(page, 'ranks');
  assert.equal(await page.evaluate('nine.store.flights[0].name'), 'Zoe 9');
  assert.match((await page.textContent('.list .me')) ?? '', /Zoe 9/);
  await page.click('.again');
  await phase(page, 'play', 10000);
  await page.context().close();
});

await check('somebody walks away: the flight is filed and the title comes back by itself', async () => {
  const { page } = await open({ query: '&speed=14&idle=0.2' });
  await page.mouse.click(320, 200);
  await phase(page, 'play');
  await page.waitForFunction('nine.phaseT > 1');
  await page.mouse.click(300, 160);
  await phase(page, 'ranks', 90000);
  assert.equal(await num(page, 'nine.store.flights.length'), 1);
  await phase(page, 'title', 60000);
  assert.equal(await page.evaluate('nine.run'), null);
  await page.context().close();
});

await check('the first flight waits for the first cloud, the second one does not', async () => {
  const { page } = await open({ query: '&speed=2&idle=99' });
  const held = async (): Promise<boolean> => {
    await page.waitForFunction('nine.phase === "play" && (nine.hold > 0 || nine.n > nine.mark.until)', undefined, { timeout: 60000 });
    return (await num(page, 'nine.hold')) > 0;
  };
  await page.mouse.click(320, 200);
  assert.equal(await held(), true);
  assert.equal(await page.textContent('.here:not(.off)'), 'Tap here');
  const [x, y] = (await page.evaluate('nine.view.toScreen(nine.mark.x, nine.mark.y)')) as [number, number];
  await page.mouse.click(x, y);
  await page.waitForFunction('nine.sayFor > 0', undefined, { timeout: 20000 });
  assert.match((await page.textContent('.hint')) ?? '', /^Eight clouds left/);
  assert.equal(await page.locator('.here:not(.off)').count(), 0, 'the mark is gone');
  await phase(page, 'result', 60000);
  await page.click('.save');
  await page.click('.again');
  await phase(page, 'play', 10000);
  assert.equal(await held(), false);
  await page.context().close();
});

await check('tapping the title again and again costs no cloud, and the mark stays until the light is stopped', async () => {
  const { page } = await open({ query: '&idle=99' });
  for (let i = 0; i < 5; i++) {
    await page.mouse.click(320, 200);
    if ((await page.evaluate('!!nine.run && nine.n >= nine.sky.field.open - 8')) === true) break;
  }
  await phase(page, 'play');
  await page.waitForFunction('nine.n > nine.sky.field.open', undefined, { timeout: 20000 });
  assert.equal(await num(page, 'nine.run.cloudsLeft'), 9);
  /* A cloud far away from the light does not end the lesson. */
  await page.evaluate('nine.place(nine.mark.x + 700, 800)');
  await page.waitForTimeout(250);
  assert.equal(await num(page, 'nine.run.cloudsLeft'), 8);
  assert.equal(await page.evaluate('nine.marking'), true);
  await page.evaluate('nine.place(nine.mark.x, nine.mark.y)');
  await page.waitForFunction('!nine.marking', undefined, { timeout: 5000 });
  await page.waitForFunction('nine.n > nine.sky.field.first + 400', undefined, { timeout: 30000 });
  assert.equal(await num(page, 'nine.run.flyingCount'), 5);
  await page.context().close();
});

await check('a start by accident leaves no trace on the board', async () => {
  const { page } = await open({ query: '&speed=14&idle=0.2' });
  await page.mouse.click(320, 200);
  await phase(page, 'result', 90000);
  await phase(page, 'title', 60000);
  assert.equal(await num(page, 'nine.store.flights.length'), 0);
  await page.context().close();
});

await check('the crew panel opens by holding the corner, not by tapping it', async () => {
  const { page } = await open({});
  await page.mouse.move(20, 20);
  await page.mouse.down();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate('nine.ui.crewOpen'), false, 'not at once');
  await page.waitForFunction('nine.ui.crewOpen', undefined, { timeout: 15000 });
  await page.mouse.up();
  await page.click('[data-do="prize:7"]');
  await page.click('[data-do="full"]');
  await page.waitForFunction('document.fullscreenElement', undefined, { timeout: 5000 });
  await page.click('[data-do="full"]');
  await page.waitForFunction('!document.fullscreenElement', undefined, { timeout: 5000 });
  assert.equal(await page.evaluate('nine.store.settings.prizeFrom'), 7);
  const before = await page.evaluate('nine.sky.id');
  await page.click('[data-do="sky:next"]');
  assert.notEqual(await page.evaluate('nine.sky.id'), before);
  await page.click('[data-do="close"]');
  assert.equal(await page.evaluate('nine.phase'), 'title');
  await page.mouse.click(20, 20);
  await phase(page, 'play', 3000);
  await page.context().close();
});

await check('a new day brings a new sky', async () => {
  const { page } = await open({});
  const before = await page.evaluate('nine.sky.id');
  await page.evaluate('(() => { const D = Date; const shift = 86400000; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + shift); } static now() { return D.now() + shift; } }; })()');
  await page.evaluate('nine.enterTitle()');
  assert.notEqual(await page.evaluate('nine.sky.id'), before);
  await page.context().close();
});

await check('a pinned guest becomes the one to beat, and the crew can take a name off the board', async () => {
  const { page } = await open({ query: '&speed=14&idle=99' });
  await page.mouse.click(320, 200);
  await phase(page, 'result', 60000);
  await page.click('.save');
  await phase(page, 'ranks');
  await page.evaluate("nine.crew(true)");
  await page.click('[data-do="pin"]');
  await page.click('[data-do="close"]');
  await page.click('.done');
  await phase(page, 'title', 10000);
  assert.match((await page.textContent('.today')) ?? '', /The one to beat/);
  /* And off the board again: the first tap only asks. */
  await page.evaluate('nine.crew(true)');
  await page.click('.crew .names button');
  assert.equal(await num(page, 'nine.store.flights.length'), 1);
  await page.click('.crew .names button');
  await page.waitForFunction('nine.store.flights.length === 0');
  assert.match((await page.textContent('.crew .names')) ?? '', /Nobody/);
  await page.context().close();
});

await check('the code on the ranking opens the same sky on another machine, with that flight to beat', async () => {
  const { page } = await open({ w: 1280, h: 720, query: '&speed=14&idle=99&home=https://nine-clouds.example/play/' });
  await page.mouse.click(640, 400);
  await phase(page, 'play');
  await page.waitForFunction('nine.phaseT > 1');
  await page.mouse.click(600, 320);
  await phase(page, 'result', 60000);
  await page.click('.save');
  await phase(page, 'ranks');
  await page.waitForTimeout(900);
  const flight = (await page.evaluate('nine.store.flights[0]')) as { name: string; score: number; sky: string };
  const shot = (await page.screenshot()).toString('base64');
  /* Seen through a phone: smaller, tilted, a little out of focus. */
  const reader = await page.context().newPage();
  await reader.addScriptTag({ path: resolve('node_modules/jsqr/dist/jsQR.js') });
  const link = (await reader.evaluate(`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${shot}';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 800;
    const g = c.getContext('2d');
    g.fillStyle = '#777'; g.fillRect(0, 0, 1200, 800);
    g.filter = 'blur(0.7px)';
    g.translate(60, 10); g.rotate(0.09); g.scale(0.88, 0.88);
    g.drawImage(img, 0, 0);
    return jsQR(g.getImageData(0, 0, 1200, 800).data, 1200, 800)?.data ?? '';
  })()`)) as string;
  assert.match(link, /^https:\/\/nine-clouds\.example\/play\/#f=[\w-]+$/);
  await page.context().close();

  const other = await open({ query: new URL(link).hash });
  assert.equal(await other.page.evaluate('nine.sky.id'), flight.sky);
  assert.match((await other.page.textContent('.say')) ?? '', new RegExp(`^${flight.name} reached Cloud \\d in this sky`));
  assert.equal(await num(other.page, 'nine.store.pinned(nine.sky.id).score'), flight.score);
  assert.match((await other.page.textContent('.today')) ?? '', /The one to beat/);
  await other.page.context().close();
});

await check('sound starts with the first touch under the normal rules of the browser', async () => {
  const strict = await launch(['--autoplay-policy=document-user-activation-required'], ['--autoplay-policy=no-user-gesture-required']);
  const ctx = await strict.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true });
  const page = await ctx.newPage();
  /* Looking from outside would already count as a gesture, so the page reports by itself. */
  await page.addInitScript(`setInterval(() => {
    if (!window.nine) return;
    if (!nine.sound.ctx) nine.sound.unlock();
    console.log('sound ' + nine.sound.ctx.state + ', touched ' + navigator.userActivation.hasBeenActive);
  }, 150)`);
  const heard: string[] = [];
  page.on('console', (m) => heard.push(m.text()));
  const until = async (text: string): Promise<void> => {
    for (let i = 0; i < 600 && !heard.includes(text); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.ok(heard.includes(text), `never saw "${text}", last was "${heard.at(-1)}"`);
  };
  await page.goto(`${url}?q=0&dpr=1`);
  await until('sound suspended, touched false');
  await page.touchscreen.tap(320, 200);
  await until('sound running, touched true');
  await strict.close();
});

await check('a damaged link is ignored', async () => {
  const { page } = await open({ query: '#f=AAAAdamagedAAAA' });
  assert.equal(await num(page, 'nine.store.flights.length'), 0);
  assert.match((await page.textContent('.say')) ?? '', /Stop the light/);
  await page.context().close();
});

await check('a phone in the queue shows its best flight as a pass, also after a reload', async () => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 300)));
  /* An invitation without a flight in it. */
  await page.goto(`${url}?q=0&dpr=1&manual#b=${encode({ sky: 4, name: '', taps: [] })}`);
  const ready = async (): Promise<void> => {
    await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
    await page.evaluate(STEPPER);
  };
  await ready();
  assert.match((await page.textContent('.say')) ?? '', /the sky they fly at the booth/);
  assert.equal(await page.evaluate('nine.sky.id'), 's4');
  const fly = async (skip: number, name: string): Promise<number> => {
    await page.evaluate(`(() => {
      const taps = nine.par.taps.filter((_, i) => i !== ${skip});
      nine.auto = (run) => { while (taps.length && taps[0].tick === run.tick + 1) { const {x, y} = taps.shift(); nine.place(x, y); } };
      nine.start(true);
      __until(() => nine.phase === 'play');
      __until(() => nine.phase === 'result');
      nine.save('${name}');
      __step(1);
    })()`);
    return num(page, 'nine.saved.score');
  };
  const best = await fly(3, 'Ana');
  const code = await page.getAttribute('.pass .qr path', 'd');
  const worse = await fly(1, 'Ana');
  assert.ok(worse < best, `${worse} should be less than ${best}`);
  assert.equal(await page.getAttribute('.pass .qr path', 'd'), code, 'the pass stays with the better flight');
  assert.match((await page.textContent('.take')) ?? '', /This is your best flight/);
  /* It waits for the camera as long as it takes. */
  await page.evaluate('for (let i = 0; i < 90; i++) __step(1, false)');
  assert.equal(await page.evaluate('nine.phase'), 'ranks');
  await page.reload();
  await ready();
  assert.equal(await page.evaluate('nine.phase'), 'ranks');
  assert.equal(await page.getAttribute('.pass .qr path', 'd'), code);
  await ctx.close();
});

await check('a camera that is blocked, missing or pulled out leaves the game alone and says so', async () => {
  const { page } = await open({ w: 1280, h: 720 });
  const status = (): Promise<string | null> => page.textContent('.queue');
  const camera = async (on: boolean): Promise<void> => {
    await page.evaluate('nine.crew(true)');
    await page.click(`[data-do="camera:${on ? 'on' : ''}"]`);
  };
  for (const [name, says] of [['NotAllowedError', /blocked the camera/], ['NotFoundError', /No camera found/], ['NotReadableError', /another program/]] as const) {
    await page.evaluate(`window.real ??= navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', '${name}'))`);
    await camera(true);
    await page.waitForFunction('nine.desk.status && !nine.desk.status.startsWith("Waiting")');
    assert.match((await status()) ?? '', says);
    assert.equal(await page.isVisible('.d-lens'), false);
    await camera(false);
  }
  await page.evaluate('navigator.mediaDevices.getUserMedia = window.real');
  await camera(true);
  await page.waitForFunction('nine.desk.on');
  await page.evaluate('nine.crew(false)');
  await page.waitForSelector('.d-lens', { state: 'visible' });
  /* Pulled out, and back again after a few seconds without anybody touching the computer. */
  await page.evaluate('nine.desk.stream.getVideoTracks()[0].dispatchEvent(new Event("ended"))');
  assert.equal(await page.evaluate('nine.desk.on'), false);
  await page.waitForFunction('nine.desk.on', undefined, { timeout: 15000 });
  /* The strip makes room for a flight. */
  await page.mouse.click(640, 200);
  await phase(page, 'play', 5000);
  await page.waitForSelector('.d-lens', { state: 'hidden' });
  await page.context().close();
});

await check('every text fits on every screen, with the longest content it can have', async () => {
  const found: string[] = [];
  await checkLayouts(b, (line) => found.push(line));
  assert.deepEqual(found, []);
});

await check('a handoff races the saved taps, and a coach replay cannot replace the score', async () => {
  const { page } = await open({ query: '&manual&idle=99' });
  await page.evaluate(STEPPER);
  await page.evaluate(`(() => {
    nine.store.saveSettings({ sky: 's4' });
    nine.enterTitle();
    window.fly = (skip) => {
      const taps = nine.par.taps.filter((_, i) => i !== skip);
      nine.auto = (run) => {
        while (taps.length && taps[0].tick === run.tick + 1) {
          const {x, y} = taps.shift();
          nine.place(x, y);
        }
      };
    };
    fly(1);
    nine.start();
    __until(() => nine.phase === 'result');
    nine.save('Mika');
    __step(0.6);
  })()`);
  const earlier = await num(page, 'nine.saved.score');
  await page.click('.challenge');
  await page.evaluate('__step(0.5); __step(0.5)');
  assert.match((await page.textContent('.say'))!, /Beat Mika/);
  assert.equal(await page.evaluate('nine.lastName'), '');
  assert.equal(await page.evaluate('nine.store.settings.pin'), '');
  await page.evaluate('fly(2)');
  await page.mouse.click(180, 160);
  await page.evaluate('__until(() => nine.run.tick > 1550); __step(0.01)');
  assert.equal(await page.evaluate('nine.lesson'), true);
  assert.equal(await page.evaluate('nine.sky.id'), 's4');
  assert.match((await page.textContent('.race'))!, /Mika.*ahead/);
  assert.equal(await num(page, 'nine.race.ghost.run.tick'), await num(page, 'nine.run.tick'));
  await page.evaluate(`__until(() => nine.phase === 'result'); __step(2); __step(0.6)`);
  const original = await num(page, 'nine.run.score().total');
  const better = await num(page, 'nine.advice.change.total');
  const shown = (n: number): string => n.toLocaleString('en-US');
  assert.ok(better > original && original > earlier);
  assert.ok((await page.textContent('.note'))!.includes(shown(original - earlier)));
  await page.click('.watch');
  await page.evaluate('__step(0.6)');
  assert.ok((await page.textContent('.clip-score'))!.includes(shown(original)));
  await page.click('.after');
  await page.evaluate('__step(1.7); nine.save("Coach")');
  assert.ok((await page.textContent('.clip-score'))!.includes(shown(better)));
  assert.equal(await num(page, 'nine.store.flights.length'), 1);
  await page.click('.before');
  await page.evaluate('__step(0.2); __until(() => nine.clip.after); __step(0.5)');
  assert.equal(await page.getAttribute('.after', 'aria-pressed'), 'true');
  await page.evaluate('__until(() => !nine.clip); __step(0.6)');
  assert.equal(await num(page, 'nine.run.score().total'), original);
  await page.click('.save');
  await page.evaluate('__step(0.6)');
  assert.equal(await num(page, 'nine.saved.score'), original);
  await page.click('.again');
  await page.evaluate('__step(0.5); __step(0.5)');
  assert.match((await page.textContent('.race'))!, /Last flight/);
  await page.context().close();
});

await check('both screens recover from a lost graphics context, even with two taps in one tick', async () => {
  const { page } = await open({ query: '&manual' });
  await page.evaluate(STEPPER);
  const board = await page.context().newPage();
  board.on('pageerror', (e) => errors.push(String(e)));
  await board.goto(`${url}?manual&board&q=0&dpr=1`);
  await board.waitForFunction('window.nine !== undefined');
  /* Relay messages synchronously in file mode. The separate offline test uses the real channel. */
  await page.evaluate(`(() => {
    nine.store.saveSettings({sky: 's4'});
    nine.enterTitle();
    window.messages = [];
    nine.bus.send = m => messages.push(m);
    nine.start();
    __until(() => nine.run.tick > nine.run.field.open);
    nine.place(300, 240);
    nine.place(500, 300);
    __until(() => nine.phase === 'result');
    __step(0.5);
    nine.save('Ada');
    document.querySelector('.challenge').click();
    __step(0.5); __step(0.5);
    messages.length = 0;
    nine.start();
    __until(() => nine.run.tick > nine.run.field.open);
    nine.place(200, 200);
    nine.place(800, 400);
    __until(() => nine.run.tick > nine.run.field.first + 200);
    __step(0.01);
  })()`);
  const relay = async (): Promise<void> => {
    const messages = await page.evaluate('messages.splice(0)');
    await board.evaluate(`for (const m of ${JSON.stringify(messages)}) { nine.hear(m); if (m.t === 'tap') nine.hear(m); }
      for (let i = 0; i < 80; i++) nine.advance(0.05);
      nine.draw();`);
  };
  await relay();
  assert.equal(await num(board, 'nine.run.clouds.length'), 2);
  assert.match((await board.textContent('.race'))!, /Ada/);
  for (const screen of [page, board]) {
    const hash = await num(screen, 'nine.run.hash()');
    const rival = await num(screen, '(nine.ghost ?? nine.race.ghost).run.hash()');
    const counts = await screen.evaluate('JSON.stringify(__alive)');
    await screen.evaluate("window.lose = nine.renderer.gl.getExtension('WEBGL_lose_context'); lose.loseContext()");
    await screen.waitForFunction('nine.lost');
    await screen.evaluate('lose.restoreContext()');
    await screen.waitForFunction('!nine.lost');
    await screen.evaluate('nine.draw()');
    assert.equal(await num(screen, 'nine.run.hash()'), hash);
    assert.equal(await num(screen, '(nine.ghost ?? nine.race.ghost).run.hash()'), rival);
    assert.equal(await screen.evaluate('JSON.stringify(__alive)'), counts);
  }
  await page.evaluate("__until(() => nine.phase === 'result'); __step(0.1)");
  await relay();
  assert.equal(await num(board, 'nine.run.hash()'), await num(page, 'nine.run.hash()'));
  assert.equal(await board.textContent('.race'), await page.textContent('.race'));
  await page.context().close();
});

await check('a fading keyboard cannot take the next pilot’s first tap', async () => {
  const { page } = await open({ query: '&manual', w: 480, h: 270 });
  await page.evaluate(STEPPER);
  const position = await page.evaluate(`(() => {
    nine.start();
    __until(() => nine.phase === 'result');
    nine.ui.openKeys();
    __step(0.01); __step(0.6);
    const key = document.querySelector('.keys [data-k="Y"]');
    const r = key.getBoundingClientRect();
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    if (document.elementFromPoint(x, y) !== key) throw new Error('test tap must hit a live key');
    nine.ui.closeKeys();
    nine.save('Ada');
    nine.toTitle(true);
    __step(0.45);
    return { x, y };
  })()`) as { x: number; y: number };
  await page.mouse.click(position.x, position.y);
  assert.equal(await page.evaluate('nine.phase'), 'play');
  assert.equal(await page.evaluate('nine.run.cloudsLeft'), 9);
  await page.context().close();
});

await check('no script errors on the way', async () => {
  assert.deepEqual(errors, []);
});
console.log(`${passed} checks passed`);
await b.close();
