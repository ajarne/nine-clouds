/**
 * A rehearsal of the exact portable build. These tests are separate from the fast
 * unit tests. Run a single drill from a test runner or the whole file in sequence.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { Browser, Page } from 'playwright-core';
import { decodeImage, GAME, launch } from '../browser.ts';
import { BOTS } from '../../src/sim/bots.ts';
import { skyById } from '../../src/sim/daily.ts';
import { STEPPER } from '../stepper.ts';
import { holdUp } from './hold-up.ts';

const jsQR = createRequire(import.meta.url)('jsqr') as (data: Uint8ClampedArray, w: number, h: number) => { data: string } | null;
const dir = 'pictures/rehearsal';
const game = pathToFileURL('booth/nine-clouds.html');
/** What the made-up webcam sees. Chrome opens the file again whenever a camera is switched on. */
const lens = resolve(dir, 'camera.mjpeg');
const lines: string[] = [];
const captures: string[] = [];
const suite = 'Nine Clouds booth rehearsal';
let browser: Browser;
let digest = '';
let version = '';
let passed = 0;
let registered = 0;

/** Use the actual demo URL. A broken or stale invitation must fail the rehearsal. */
function invitation(): string {
  const match = readFileSync('README.md', 'utf8').match(/^#f=[A-Za-z0-9_-]+$/m);
  assert.ok(match, 'Restore the demo flight in README.md.');
  return match[0];
}

async function settle(p: Page): Promise<void> {
  await p.evaluate('__step(0.01, false); __step(0.6)');
}

async function photo(p: Page, file: string, label: string): Promise<void> {
  await p.screenshot({ type: 'jpeg', quality: 87, path: `${dir}/${file}.jpg` });
  captures.push(`![${label}](${file}.jpg)`);
}

/** Each drill gets a fresh profile. Real browser events drive the controls.
 * The pilot's clock is stepped and flight inputs are scripted. The popup uses
 * the actual clock and unmodified inter-window transport, including on reload. */
function drill(name: string, action: (p: Page) => Promise<string>, camera = false): void {
  registered++;
  it(name, { timeout: 150000 }, async () => {
    const start = performance.now();
    const own = camera ? await launch(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${lens}`]) : null;
    const ctx = await (own ?? browser).newContext({ offline: true, viewport: { width: 960, height: 540 } });
    ctx.setDefaultTimeout(15000);
    const faults: string[] = [];
    ctx.on('page', (screen) => screen.on('pageerror', (e) => faults.push(e.message)));
    ctx.on('request', (r) => {
      if (!/^(file|data|blob):/.test(r.url())) faults.push('Unexpected request outside the portable game');
    });
    let outcome = 'Failed. See the test output before opening the booth.';
    try {
      const p = await ctx.newPage();
      await p.goto(`${game.href}?manual&dpr=1&q=1${invitation()}`);
      await p.waitForFunction('window.nine');
      await p.evaluate(STEPPER);
      await settle(p);
      const note = await action(p);
      assert.deepEqual(faults, []);
      outcome = note;
      passed++;
    } finally {
      await ctx.close();
      await own?.close();
      lines.push(`| ${name} | ${outcome} | ${Math.round(performance.now() - start)} ms |`);
    }
  });
}

async function audience(p: Page): Promise<Page> {
  await p.keyboard.press('o');
  await settle(p);
  const event = p.waitForEvent('popup');
  await p.click('[data-do="screen"]');
  const board = await event;
  await board.waitForFunction('window.nine && nine.state');
  await p.keyboard.press('Escape');
  await settle(p);
  return board;
}

async function fly(p: Page): Promise<void> {
  await p.mouse.click(480, 270);
  assert.equal(await p.evaluate('nine.phase'), 'play');
  // The same scripted pilot as the demo overlooks the third cloud.
  await p.evaluate(`(() => {
    const taps = nine.par.taps.filter((_, i) => i !== 2);
    nine.auto = r => {
      while (taps.length && taps[0].tick === r.tick + 1) {
        const {x, y} = taps.shift();
        nine.place(x, y);
      }
    };
    __until(() => nine.run.tick > 1430);
    __step(0.01);
  })()`);
}

async function land(p: Page): Promise<void> {
  assert.ok(await p.evaluate('__until(() => nine.phase === "result")'));
  await p.evaluate('__step(2); __step(0.6)');
  assert.equal(await p.textContent('.total b'), '7,515');
  assert.match((await p.textContent('.note'))!, /1,739 ahead of Mika/);
}

async function sign(p: Page): Promise<void> {
  await p.click('.tag');
  await settle(p);
  await p.keyboard.type('Nova');
  await p.keyboard.press('Enter');
  await settle(p);
  assert.equal(await p.evaluate('nine.saved.name'), 'Nova');
  assert.equal(await p.evaluate('nine.saved.score'), 7515);
}

async function reset(p: Page): Promise<void> {
  await p.evaluate(`window.reset = nine.renderer.gl.getExtension('WEBGL_lose_context'); reset.loseContext()`);
  await p.waitForFunction('nine.lost');
  await p.evaluate('reset.restoreContext()');
  await p.waitForFunction('!nine.lost');
  await p.evaluate('nine.draw()');
}

describe(suite, { concurrency: false }, () => {
  before(async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/README.md`, '# Rehearsal incomplete\n\nRun the full rehearsal before using these results.\n');
    const bytes = readFileSync(game);
    digest = createHash('sha256').update(bytes).digest('hex');
    assert.ok(bytes.equals(readFileSync(new URL(GAME))), 'The booth copy differs from the built game. Rebuild first.');
    browser = await launch();
    version = browser.version();
  });

  drill('Open a shared flight', async (p) => {
    assert.equal(await p.evaluate('nine.visit?.score'), 5776, 'The README invitation must replay Mika’s 5,776 points.');
    assert.equal(await p.evaluate('nine.sky.id'), 's4');
    assert.match((await p.textContent('.today'))!, /Mika/);
    await p.mouse.click(480, 270);
    assert.ok(await p.evaluate('__until(() => nine.marking)'));
    await settle(p);
    assert.ok(await p.isVisible('.here'));
    assert.equal(await p.evaluate('nine.run.cloudsLeft'), 9);
    return 'Mika scored 5,776. The opening tap left all nine clouds available.';
  });

  drill('Reconnect the audience mid-race', async (p) => {
    const board = await audience(p);
    await fly(p);
    await board.waitForFunction('nine.state.mode === "live" && nine.state.clouds === 2');
    await board.reload();
    await board.waitForFunction('window.nine && nine.state.mode === "live"');
    // The restarted window receives the previous taps on hello, then the live clock.
    await p.evaluate('__until(() => nine.run.tick > 1620); __step(0.01)');
    await board.waitForFunction('nine.state.tick > 1550 && nine.state.clouds === 2');
    assert.match((await board.textContent('.race'))!, /Mika.*ahead/);
    await photo(board, 'audience', 'The audience window after reconnecting during the race');
    await land(p);
    await board.waitForFunction('nine.run.ended');
    assert.equal(await board.evaluate('nine.state.hash'), await p.evaluate('nine.run.hash()'));
    assert.equal(await board.textContent('.race strong'), '1,739 ahead');
    return 'The reopened window recovered both earlier taps. Both screens finished 1,739 ahead.';
  });

  drill('Restore both graphics contexts', async (p) => {
    const board = await audience(p);
    await fly(p);
    await board.waitForFunction('nine.state.mode === "live" && nine.state.clouds === 2');
    const snapshot = () => p.evaluate('[nine.run.hash(), nine.race.ghost.run.hash()]');
    const before = await snapshot();
    await reset(p);
    await reset(board);
    assert.deepEqual(await snapshot(), before);
    await land(p);
    await board.waitForFunction('nine.run.ended');
    assert.equal(await board.evaluate('nine.state.hash'), await p.evaluate('nine.run.hash()'));
    assert.equal(await board.textContent('.race'), await p.textContent('.race'));
    return 'Two forced WebGL resets. Final flight fingerprints and margins matched.';
  });

  drill('Review a rescue and pass the screen', async (p) => {
    await fly(p);
    await land(p);
    await p.click('.watch');
    await settle(p);
    assert.match((await p.textContent('.clip-score'))!, /7,515 points/);
    await p.click('.after');
    await p.evaluate('__step(0.01); __step(2.4)');
    assert.match((await p.textContent('.clip-score'))!, /5 home · 9,851 points/);
    await photo(p, 'rescue', 'The coach shows a single extra cloud');
    await p.click('.back');
    await settle(p);
    await sign(p);
    await p.click('.challenge');
    await p.evaluate('__step(0.5); __step(0.5)');
    await p.mouse.click(480, 270);
    assert.equal(await p.evaluate('nine.lastName'), '');
    assert.equal(await p.evaluate('nine.lesson'), true);
    assert.equal(await p.evaluate('nine.race.rival.name'), 'Nova');
    assert.equal(await p.evaluate('nine.store.pinned(nine.sky.id).name'), 'Mika');
    return 'Nova handed off the earned 7,515. The coach’s 9,851 stayed off the board. Mika remained pinned.';
  });

  drill('Re-aim a cloud after all nine stopped light', async (p) => {
    const flight = BOTS.onpath.play(skyById('s337').field, 27726165);
    const taps = JSON.stringify(flight.taps);
    await p.evaluate(`(() => {
      nine.visit = null;
      nine.store.saveSettings({ sky: 's337' });
      nine.enterTitle();
      const taps = ${taps};
      nine.auto = r => {
        while (taps.length && taps[0].tick === r.tick + 1) {
          const {x, y} = taps.shift();
          nine.place(x, y);
        }
      };
    })()`);
    await p.mouse.click(480, 270);
    assert.ok(await p.evaluate('__until(() => nine.phase === "result")'));
    await p.evaluate('__step(2); __step(0.6)');
    assert.equal(await p.textContent('.total b'), '6,195');
    assert.match((await p.textContent('.coach'))!, /tap nine.*same moment/);
    await p.click('.watch');
    await settle(p);
    await p.click('.after');
    await p.evaluate('__step(0.01); __step(1.7)');
    assert.match((await p.textContent('.clip-score'))!, /5 home · 7,635 points/);
    await photo(p, 'reaim', 'The ninth tap moves without changing its timing');
    await p.click('.back');
    await settle(p);
    assert.equal(await p.textContent('.total b'), '6,195');
    return 'All nine clouds stopped a light. Re-aiming tap nine brought five home instead of four. The earned 6,195 stayed put.';
  });

  drill('Take in a flight from the queue', async (p) => {
    const switchCamera = async (to: 'on' | ''): Promise<void> => {
      await p.keyboard.press('o');
      await settle(p);
      await p.click(`[data-do="camera:${to}"]`);
      await p.keyboard.press('Escape');
      await settle(p);
    };
    await holdUp(p.context(), null, lens);
    const board = await audience(p);
    await board.setViewportSize({ width: 1280, height: 720 });
    await p.evaluate('nine.advance(0)');
    await switchCamera('on');
    await board.waitForFunction('nine.desk.on && document.querySelector(".d-code .qr")');

    // Somebody in the queue scans the big screen. An independent reader stands in for the phone's camera.
    await board.waitForTimeout(500);
    const screen = await decodeImage(board, await board.screenshot());
    const link = jsQR(screen.data, screen.width, screen.height)?.data ?? '';
    assert.match(link, /^https:\/\/ajarne\.github\.io\/nine-clouds\/#b=/);

    // The same file is the page that the link leads to. The phone is another browser and knows nothing of the booth.
    const pocket = await browser.newContext({ offline: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const phone = await pocket.newPage();
    await phone.goto(`${game.href}?manual&dpr=1&q=1${new URL(link).hash}`);
    await phone.waitForFunction('window.nine');
    await phone.evaluate(STEPPER);
    await settle(phone);
    assert.match((await phone.textContent('.say'))!, /Mika reached Cloud 5 in this sky/);
    await phone.mouse.click(195, 500);
    await phone.evaluate(`(() => {
      const taps = nine.par.taps.filter((_, i) => i !== 3);
      nine.auto = r => {
        while (taps.length && taps[0].tick === r.tick + 1) {
          const {x, y} = taps.shift();
          nine.place(x, y);
        }
      };
    })()`);
    assert.ok(await phone.evaluate('__until(() => nine.phase === "result")'));
    await phone.evaluate('__step(2); __step(0.6)');
    await phone.click('.tag');
    await settle(phone);
    await phone.keyboard.type('Ana');
    await phone.keyboard.press('Enter');
    await phone.evaluate('__step(1); __step(0.6)');
    assert.ok(await phone.isVisible('.pass .qr'));
    const score = (await phone.evaluate('nine.saved.score')) as number;
    const hash = await phone.evaluate('nine.run.hash()');
    const picture = await phone.screenshot({ type: 'jpeg', quality: 92 });
    await pocket.close();

    // Ana holds the phone up. Nothing else connects the two.
    await switchCamera('');
    await board.waitForFunction('!nine.desk.on');
    // Release the blank camera before replacing its looping file. Some Chrome
    // builds keep reading the old frames if the file changes during capture.
    await holdUp(p.context(), picture, lens);
    await switchCamera('on');
    await board.waitForFunction('nine.store.flights.some(f => f.phone)', undefined, { timeout: 20000 });
    await board.waitForFunction('document.querySelector(".b-what").textContent === "From the queue" && nine.n > 420', undefined, { timeout: 40000 });
    assert.equal(await board.textContent('.b-who'), `Ana, Cloud ${Math.floor(score / 1000)}`);
    assert.equal(await board.textContent('.d-slip b'), 'Ana is 1st today');
    await photo(board, 'queue', 'A flight from the queue on the audience window, next to the phone that brought it');
    // The big screen shows the whole flight. Here it may hurry.
    await board.evaluate('while (!nine.run.ended) nine.advance(0.1)');
    assert.equal(await board.evaluate('nine.state.hash'), hash);
    await settle(p);
    assert.deepEqual(await p.evaluate('nine.store.flights.map(f => [f.name, f.score, !!f.phone])'), [['Ana', score, true], ['Mika', 5776, false]]);

    // The crew takes the name off the board. It has to disappear from the big picture as well.
    assert.match((await board.textContent('.b-who'))!, /Ana/);
    await p.keyboard.press('o');
    await settle(p);
    const name = p.locator('.crew .names button', { hasText: 'Ana' });
    await name.click();
    await p.locator('.crew .names button.on').click();
    await board.waitForFunction('!document.querySelector(".b-live").textContent.includes("Ana") && nine.store.flights.length === 1');
    return `A phone scanned the board, flew the same sky and showed its code to the camera. The booth flew it again: ${score.toLocaleString('en-US')}, the same as on the phone, and it is on the board once. When the crew takes the name off, it leaves the big picture, too.`;
  }, true);

  drill('Export scores after a reload', async (p) => {
    await fly(p);
    await land(p);
    await sign(p);
    await p.reload();
    await p.waitForFunction('window.nine');
    await p.evaluate(STEPPER);
    await p.evaluate('nine.store.ready');
    await p.keyboard.press('o');
    await settle(p);
    const pending = p.waitForEvent('download');
    await p.click('[data-do="csv"]');
    const file = await pending;
    const rows = readFileSync(await file.path(), 'utf8').trim().split(/\r?\n/);
    assert.equal(rows.length, 3);
    assert.match(rows[1]!, /"s4","Nova","7515"/);
    assert.match(rows[2]!, /"s4","Mika","5776"/);
    await file.delete();
    return 'Two saved records survived a page reload and appeared in the CSV in score order.';
  });

  after(async () => {
    await browser?.close();
    const summary = passed === registered && lines.length === registered ? `All ${passed} automated drills passed.` : 'Incomplete or failed. Review the runner output.';
    const doc = [`# ${suite}`, '', `**${summary}**`, '',
      'Each drill used a fresh offline browser profile and scripted taps. The pilot ran on a stepped clock. The audience window used live messages. Each passing drill required zero network requests and zero page errors.', '',
      '| Drill | Observation | Test duration |', '| --- | --- | ---: |', ...lines, '',
      `Chromium engine ${version}. Durations include browser work and depend on the machine. They do not measure player reaction time.`, '',
      `Portable HTML SHA-256 \`${digest}\``, '',
      '## At the venue', '',
      'Use the actual station before opening the queue. These manual checks remain separate from the automated results.', '',
      '- [ ] Disconnect Wi-Fi and open the portable file. Tap with a real finger, listen for sound and block the first beam.',
      '- [ ] Press O, open the board, drag it to the audience display and press F. Check visibility from the queue.',
      '- [ ] Save a practice flight and challenge the next pilot. Check that both displays agree at the finish.',
      '- [ ] Confirm the prize threshold and choose a fresh sky before the first visitor.',
      '- [ ] With a camera for the queue: scan the code on the board with a phone from where people wait, fly, and hold the phone up. Check the light.', '',
      ...captures.flatMap((c) => [c, ''])];
    writeFileSync(`${dir}/README.md`, doc.join('\n'));
  });
});
