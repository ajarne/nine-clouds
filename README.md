# Nine Clouds

**[Play Nine Clouds](https://ajarne.github.io/nine-clouds/)** · [JetBrains workflow](AI_SHOWCASE.md)

**Five paper gliders. Nine clouds. Can you bring the whole squad home?**

![Light grounds a glider. A cloud stops the light, and the next one stands where two lights meet the route](docs/images/play.webp)

In a tactical shooter, a cloud would be a smoke. Which line of sight matters, for how long, and what can you spend on it? Aim trainers test the
hand. This tests that decision: with one finger, in under a minute, for the person who happens to walk past a booth.

A cloud burns away after about five seconds. Too early is as bad as too late, and one in the right place stops three lights. Save clouds, and you
might still have the big golden one when dawn breaks.

## The whole queue flies

![The big screen shows a flight that somebody in the queue has flown on a phone. Below it, a code to scan and a camera that sees the phone](docs/images/queue.jpg)

At a booth one person plays and fifteen wait. Here they do not have to. They scan the code on the big screen and fly the same sky on their own phones. Then they hold the phone up to a camera, and the flight is on the board.

There is no server in between, and no app and no account. A flight is a sky and at most nine taps, so it fits into a code of 37<!--=pass.modules--> by 37<!--=pass.modules--> dots. The booth does not believe the score. It flies the taps again and writes down what comes out. Then the big screen shows that flight to everybody who waits.

[Download the offline game](booth/nine-clouds.html) · [Race a friend](#try-a-race-on-your-own) · [See the coach replay](#replay-a-decision) · [Read the WebStorm workflow](AI_SHOWCASE.md) · [Check the evidence](EVIDENCE.md)

## Play a round

1. Download [nine-clouds.html](booth/nine-clouds.html). On a repository file preview, choose **Download raw file**. Open the saved file in Chrome or Edge with WebGL 2 enabled. The whole game fits in about 331<!--=file.kB--> kB and works offline.
2. Tap anywhere. The squad flies by itself. When the first light slows the action, tap the marked spot. Then look for the next beam crossing the route.
3. Click to open a cloud. On a touch screen, aim with your finger and lift to place it. A cloud lasts about five seconds. Too close to a lamp, it burns away sooner.
4. Tap **Save flight** to use the suggested callsign, or tap the name to change it first. Choose **Challenge a friend** and hand over the screen.

A typical full flight lasts 47<!--=seconds.total--> seconds. The next pilot gets the same sky and the first light lesson. Watch the margin below the score. It compares both flights at the same instant, even during slow motion. Your rival’s taps stay hidden. If someone loses the whole squad early, the result compares both final scores.

**Fly again** races your last flight unless a guest is pinned. **Challenge a friend** hands off just this flight and leaves the crew’s guest setting intact. **Next pilot** returns to the regular title screen.

## Try a race on your own

![A cloud blocks two lights and puts the current pilot ahead of the recorded flight](docs/images/race.jpg)

Mika is a scripted pilot from the demo. In a fresh browser profile, open the game. Append this fragment to the address, press Enter, then reload the page. That saves Mika’s flight on the local board and pins it as the score to beat. Tap to start.

```text
#f=IEYUCXYTWUUsGFilV7VxYqHpJYWukQULF0phlHRhoRNaWthAkQ
```

With the [development server](#run-from-source) running, [race Mika on localhost](http://localhost:5173/#f=IEYUCXYTWUUsGFilV7VxYqHpJYWukQULF0phlHRhoRNaWthAkQ). The game reconstructs the score from the taps. The link carries no score.

## Replay a decision

At the result, look for **Replay tip** before saving. The coach tries changes to one cloud at a time. If a change brings more gliders home, or earns a better score with the whole squad home, the game can show the moment twice. Switch between **Your flight** and **Coach**. Each caption gives the final result of its version. **Back to score** returns to the original flight. Only the original can go on the board.

Used every cloud? Even if all nine stopped a light, the coach can suggest a different aim. In [this replay](evidence/rehearsal/reaim.jpg), keeping the rhythm and moving just the ninth tap brings the last glider home.

A general tip appears when the coach has no specific change to show. To see a guaranteed example, compare [the missed beam](docs/images/before.jpg) with the extra cloud below. After [building the game](#run-from-source), run `node tools/race-film.ts` to recreate both views in `pictures/`. With FFmpeg on the command line, `node tools/race-film.ts pictures/demo.mp4` records the scripted handoff, race and rescue. The [browser test](tools/e2e.ts) verifies that the improved score cannot replace the original.

![The coach adds one cloud in the middle sky and all five gliders get home](docs/images/coach.jpg)

## Read the score

* A glider in the light for about half a second is grounded. That lamp takes 2.3<!--=rule.relight--> seconds to relight.
* The golden ninth cloud is the biggest and lasts longest. Each glider that lands earns 1,000<!--=rule.glider--> points, including credit for the skies it crossed. A grounded glider keeps credit for skies already crossed.
* Catch two lights with one cloud for 400<!--=rule.double--> points or three for 800<!--=rule.triple-->. There are also points for close calls and time sheltered.
* All five home earns an extra 500<!--=rule.full--> points, plus 500<!--=rule.kept--> for each unused cloud. Everyone reaches at least Cloud 1. Cloud 9 starts at 9,000<!--=rule.cloud9--> points.

## Run a booth

[See the booth rehearsal](evidence/rehearsal/README.md) for a pre-opening checklist and screenshots of the audience view and coach replay. The checklist keeps the on-site steps separate from the automated tests.

1. Open the offline file. Turn off sleep and notifications. Press **O**, or hold the top left corner of the title screen, for booth settings.
2. Choose a sky, volume and optional prize threshold. The daily sky changes at local midnight. Pick a different sky to run another round with a new board.
3. Choose **Open the board**, drag the second window to the audience display and press **F** for full screen. The audience sees the current flight, the live margin during a race and the standings. Between pilots it can replay the leading flight or a pinned guest.
4. After a guest flies, use **Make it the one to beat** to pin the latest flight. For a visitor’s own recording, configure a public address as described below.
5. Let the queue fly. Point a webcam at the people who wait and choose **Camera** under **Phones from the queue**. The strip with the code appears on the board, or on the title screen of a booth with a single display. The picture stays in that window. Nothing is recorded or sent. Flights from a phone carry a small phone on the board, so the crew can keep prizes for flights at the booth.
6. The on-screen keyboard filters names. The crew can remove a name from the top of the board and export results with **Save as CSV**. For a short trial with people, use the [booth playtest guide](docs/PLAYTEST.md).

A flight left idle after placing a cloud saves under the last callsign or a generated one. A flight with no clouds times out without an automatic save. Scores stay in the local browser profile. The game uses local storage and IndexedDB where available. Clearing both removes the saved history.

**Take the flight home.** The QR code on the saved ranking carries the sky, callsign and taps. A phone opening that link gets the same flight to beat. All codes lead to the public game. A copy served over HTTPS uses its own address, and `?home=` followed by another one changes it. Phones need a connection for their first visit. The booth needs none.

**Try the queue on your own.** Open the game on a laptop, press **O**, choose **Camera** and go back to the sky. Scan the code with your phone, fly, choose **Save flight**, and hold the phone up to the laptop, about a forearm away.

## Does planning pay?

The tactical decision is where to spend limited cover. To test it, eleven<!--=bots.kinds--> kinds of simulated pilots flew all 366<!--=skies.count--> skies. These are models of play. A visitor study is still needed to find out which moments people enjoy or misunderstand.

| Simulated pilot | Mean gliders home out of five | Cloud at median score |
| --- | ---: | ---: |
| Random taps | 0.0<!--=random.home--> | 1<!--=random.cloud--> |
| Perfect aim after a glider lights up | 1.7<!--=reflex.home--> | 4<!--=reflex.cloud--> |
| First attempt with late, imprecise taps | 1.8<!--=novice.home--> | 4<!--=novice.cloud--> |
| Looks four seconds ahead with simulated aiming error | 4.9<!--=reader.home--> | 8<!--=reader.cloud--> |
| Autopilot with advance knowledge of the route | 5.0<!--=planner.home--> | 9<!--=planner.cloud--> |

The best of 2,196<!--=random.runs--> random flights reached Cloud 2<!--=random.bestCloud-->. Read [the design rationale](docs/CONCEPT.md) and [the full measurements and limits](EVIDENCE.md), including a hardware-accelerated offline race on an Apple M4. A physical touch screen and an event crowd remain untested.

## Built with WebStorm

**Rehearse the booth before opening.** After the [build and browser setup](#run-from-source), choose **Booth rehearsal** from the [shared run configurations](.run/) or run `npm run rehearsal`. A single browser runs the portable file offline. The seven drills reload the audience window during a race, reset the graphics on both screens, test the handoff after a coach replay, move a cloud when all nine stopped light, take in a flight from a phone and check a CSV export after reloading. For the phone, a second browser scans the big screen, flies, and is held up to a made-up webcam. The report in `pictures/rehearsal/README.md` includes the tested file’s fingerprint, screenshots and a checklist for the crew.

WebStorm’s bundled Node.js reporter recorded [the events of the first six drills](evidence/rehearsal/webstorm.txt). The [reproduction guide](docs/webstorm/README.md#run-the-booth-rehearsal) explains how to run it with a local WebStorm installation.

WebStorm’s command-line inspections flagged duplicate graphics recovery logic in the game and the audience window. Both now share [one recovery routine](src/render/recover.ts). A browser check forces a graphics reset in each window during a race and compares the flight states. See the [inspection reports and reproduction steps](docs/webstorm/README.md) and [AI workflow story](AI_SHOWCASE.md).

## Run from source

Use Node 22.18 or newer. These commands start the development server.

```sh
npm ci
npm run dev
```

For a complete check, install the test browser once, then run the same sequence configured in [All checks](.run/).

```sh
npx playwright-core install chromium
npm run verify
```

* `npm run build` type-checks the code, builds the hosted site in `dist/` and writes the portable HTML in `booth/`.
* `npm run verify` runs the build, unit tests and browser checks in sequence.
* After building, `node tools/e2e.ts handoff` runs the race and coach replay check. `node tools/race-film.ts` produces stills in `pictures/` using the scripted demo flights.
* The [simulation](src/sim) owns the rules, [playback](src/sim/playback.ts) replays taps by tick, [WebGL](src/render) draws the sky, and [Web Audio](src/audio) synthesises the score and sound effects. The codes are [written](src/ui/qr.ts) and [read](src/ui/read-qr.ts) by the game itself. There are no runtime libraries.

## Credits and licence

The game uses the [MIT licence](LICENSE). Bagel Fat One and Kodchasan are distributed under the [SIL Open Font License](public/licences). The portable game contains the licence texts. Nine Clouds is an independent fan project for the hackathon. Cloud9 and JetBrains have not endorsed it.
