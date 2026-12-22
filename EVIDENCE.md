# Evidence

The [evidence files](evidence/) record simulation and browser measurements. `npm run docs` fills in the marked numbers. `npm test` checks that they match the saved measurements.

The original browser measurements used two processor cores and Chrome 158 drawing WebGL in software. The simulation and scoring rules are unchanged. The [new hardware run](#10-racing-on-a-laptop-gpu) and browser tests cover the added races, coach clips and recovery of both displays. All pilots described below are automated.

Before running a browser check, follow the [build instructions](README.md#run-from-source). Measurement tools can replace the matching files under `evidence/`.

## 1. Does thinking pay?

`npm run bots` tests eleven<!--=bots.kinds--> kinds of simulated pilot on all 366<!--=skies.count--> skies, for 13,908<!--=bots.flights--> flights. The [models](src/sim/bots.ts) vary in how far ahead they look, how long they take to act and how precisely they aim. All place clouds through the same simulation. The autopilot plans with advance knowledge of the route.

![Scores of all players](evidence/players.png)

| Player | Gliders home, of five | Nobody home | Score, median | One in ten below, one in ten above | Cloud |
| --- | --- | --- | --- | --- | --- |
| Does nothing | 0.0<!--=idle.home--> | 100%<!--=idle.none--> | 500<!--=idle.median--> | 500<!--=idle.p10--> and 500<!--=idle.p90--> | 1<!--=idle.cloud--> |
| Taps at random | 0.0<!--=random.home--> | 100%<!--=random.none--> | 500<!--=random.median--> | 500<!--=random.p10--> and 798<!--=random.p90--> | 1<!--=random.cloud--> |
| Drops a cloud on the squad at a steady beat | 0.0<!--=onsquad.home--> | 98%<!--=onsquad.none--> | 1,437<!--=onsquad.median--> | 512<!--=onsquad.p10--> and 2,385<!--=onsquad.p90--> | 1<!--=onsquad.cloud--> |
| Covers one lighthouse after the other, perfect timing | 0.7<!--=onlamps.home--> | 47%<!--=onlamps.none--> | 1,988<!--=onlamps.median--> | 1,411<!--=onlamps.p10--> and 2,917<!--=onlamps.p90--> | 1<!--=onlamps.cloud--> |
| Reflex model with perfect aim, 0.2 s after a glider is lit | 1.7<!--=reflex.home--> | 13%<!--=reflex.none--> | 4,693<!--=reflex.median--> | 3,704<!--=reflex.p10--> and 6,003<!--=reflex.p90--> | 4<!--=reflex.cloud--> |
| First try, one light at a time, late, imprecise, misses some | 1.8<!--=novice.home--> | 20%<!--=novice.none--> | 4,689<!--=novice.median--> | 2,964<!--=novice.p10--> and 6,446<!--=novice.p90--> | 4<!--=novice.cloud--> |
| A few tries in, one light at a time, decent hands | 3.3<!--=casual.home--> | 3%<!--=casual.none--> | 6,109<!--=casual.median--> | 4,332<!--=casual.p10--> and 7,715<!--=casual.p90--> | 6<!--=casual.cloud--> |
| One light at a time, perfect hands | 4.8<!--=onpath.home--> | 0%<!--=onpath.none--> | 7,619<!--=onpath.median--> | 6,544<!--=onpath.p10--> and 8,454<!--=onpath.p90--> | 7<!--=onpath.cloud--> |
| Reader looking 4 s ahead with simulated aiming error | 4.9<!--=reader.home--> | 0%<!--=reader.none--> | 8,953<!--=reader.median--> | 8,041<!--=reader.p10--> and 9,720<!--=reader.p90--> | 8<!--=reader.cloud--> |
| Expert looking 7 s ahead with steady hands | 5.0<!--=expert.home--> | 0%<!--=expert.none--> | 9,251<!--=expert.median--> | 8,484<!--=expert.p10--> and 9,840<!--=expert.p90--> | 9<!--=expert.cloud--> |
| Autopilot planning the whole route | 5.0<!--=planner.home--> | 0%<!--=planner.none--> | 9,923<!--=planner.median--> | 9,576<!--=planner.p10--> and 10,059<!--=planner.p90--> | 9<!--=planner.cloud--> |

* Random tapping scored a median 500<!--=random.median--> points. The best of 2,196<!--=random.runs--> random flights got 2,799<!--=random.best--> points, reaching Cloud 2<!--=random.bestCloud-->.
* The model with perfect aim that waits until a glider lights up scored close to the imprecise first-try model. The reader, who looks ahead for ways to catch multiple beams, scored substantially higher.
* The first-try model outscored random tapping on 366<!--=wins.novice.random--> of 366<!--=skies.count--> skies. The reader beat the model with perfect aim that addresses one light at a time on 347<!--=wins.reader.onpath--> skies.

These models use assumed timing, attention and accuracy. Results show which strategies the rules favour. They cannot estimate how first-time visitors actually perform.

## 2. How were the skies selected?

`npm run skies` built 56,413<!--=skies.boards--> parts of skies and kept 4,014<!--=skies.boardsKept-->, then flew
2,286<!--=skies.tried--> combinations of three until 366<!--=skies.count--> were good enough. A sky has to let the autopilot bring everybody
home with at least 9,500 points, allow partial success for the novice model, refuse steady tapping, contain a place where one cloud
stops three lights, and have a spot for the first mark that works from the first moment on.

The autopilot needs seven<!--=skies.used--> clouds on a typical sky and never more than nine<!--=skies.usedMost-->, and scores between
9,501<!--=skies.parMin--> and 10,246<!--=skies.parMax-->. `npm test` flies 20 skies from all over the table against the stored scores.

**Can the picture guide a decision?** An agent planned taps from still pictures of one sky. `node tools/by-eye.ts` replayed the plan and brought five<!--=eye.home--> gliders home with eight<!--=eye.clouds--> clouds, three<!--=eye.doubles--> doubles, one<!--=eye.triples--> triple and 8,542<!--=eye.score--> points. The autopilot scores 9,801<!--=eye.autopilot--> on that sky. The tool can generate pictures for another sky or fly a new plan. This single example leaves open whether a visitor can read the scene under time pressure.

## 3. The first light of a first flight

The tutorial shows a place for the first cloud. `node tools/pace.ts` checks whether a tap there saves the squad from the first light, at every tick when the mark is visible.

* The mark fails on 0<!--=mark.wrong--> of 366<!--=skies.count--> skies. Our first version, the middle of the lit stretch shown from the start,
  failed on 187<!--=mark.before-->.
* A tap up to 40 units beside the mark, 2.5% of the board width, works in 94%<!--=mark.beside--> of cases. A random tap anywhere on the board
  at the same moments works in 3%<!--=mark.anywhere--> of cases.
* It appears within 0.9<!--=mark.after--> seconds after the tap that starts the flight, and at least 2.5<!--=mark.window--> seconds before the light. If the squad is still exposed,
  the action slows for about four seconds.

**How soon can the first light come?** The original opening showed 5.6<!--=opening.whole.wait--> seconds of flight before the first light. The next comparison tests shorter openings, using bots without the mark on every third sky.

| First light after | First try, gliders home | A few tries in | First light catches a novice bot |
| --- | --- | --- | --- |
| 5.6<!--=opening.whole.wait--> s | 1.7<!--=opening.whole.novice--> | 3.3<!--=opening.whole.casual--> | 14%<!--=opening.whole.hit--> |
| 3.4<!--=opening.now.wait--> s, the game now | 1.7<!--=opening.now.novice--> | 3.2<!--=opening.now.casual--> | 12%<!--=opening.now.hit--> |
| 2.0<!--=opening.two.wait--> s | 1.8<!--=opening.two.novice--> | 3.3<!--=opening.two.casual--> | 12%<!--=opening.two.hit--> |
| 1.5<!--=opening.short.wait--> s | 1.8<!--=opening.short.novice--> | 3.3<!--=opening.short.casual--> | 14%<!--=opening.short.hit--> |
| 1.2<!--=opening.least.wait--> s | 1.7<!--=opening.least.novice--> | 3.3<!--=opening.least.casual--> | 37%<!--=opening.least.hit--> |

The game uses 3.4<!--=rule.opening--> seconds to leave time to find the mark and read the instruction. The squad takes 0.9<!--=rule.settle--> seconds to settle into the sky.

## 4. Is it too calm?

The timing model in `node tools/pace.ts` gives a median full flight of 47<!--=seconds.total--> seconds. The median for each phase is 3.4<!--=seconds.opening--> seconds to the first light, 27.7<!--=seconds.near--> near a light, 5.6<!--=seconds.look--> in slow motion entering a new sky, 5.2<!--=seconds.rush--> at higher speed away from lights and 4.7<!--=seconds.landing--> to land. These medians are calculated independently. The median longest wait between lights fell from 7.6<!--=wait.before--> seconds at constant speed to 2.9<!--=wait.now--> seconds, excluding the slow introduction to each new sky.

The same bot comparison tests faster flight while holding reaction times constant.

| World | First try, gliders home | A few tries in | Reader |
| --- | --- | --- | --- |
| As it is | 1.7<!--=world100.novice--> | 3.2<!--=world100.casual--> | 4.9<!--=world100.reader--> |
| 1.2 times as fast | 1.5<!--=world120.novice--> | 3.1<!--=world120.casual--> | 4.9<!--=world120.reader--> |
| 1.5 times as fast | 1.4<!--=world150.novice--> | 3.1<!--=world150.casual--> | 4.9<!--=world150.reader--> |

The novice model lost more gliders as the world sped up. The reader’s average barely changed. The game accelerates in quiet stretches and keeps its pace near lights.

## 5. Does the coach’s advice work?

Before suggesting an earlier tap, the coach flies the same route with that one cloud placed earlier. `npm test` reads the suggestion, flies the change again and compares the results for novice and practised models. The coach gives a general tip if the tested changes yield no qualifying improvement.

The result now includes **Replay tip** when the coach finds a specific change. [The playback tests](tests/playback.test.ts) compare both versions with the original simulation. The browser test switches versions, waits for the clip to end, then checks the score that reaches the board.

**When all nine clouds worked.** The [new test](tests/rescue.test.ts) starts with four gliders home and at least one beam stopped by every cloud. In sky `s337`, the coach tests a different aim for tap nine at the same instant. [The browser drill](evidence/rehearsal/README.md) shows all five making it and verifies that the player keeps the earned 6,195 points.

The coach first tests the familiar timing suggestions. It can then move a cloud closer to a beam crossing or partway towards the lamp. The simulator still applies heat, blocked beams and the ninth-cloud bonus. To keep the result screen responsive, trials reuse snapshots from before the first changed tap. A trial can stop early if too many gliders have already fallen for it to win.

## 6. Is a flight the same everywhere?

The second screen, replays and phone links reconstruct a flight from its taps. The simulation advances in fixed ticks, uses seeded generation and avoids the wall clock and browser-specific trigonometric rounding.

* In `node tools/engines.ts`, 120<!--=engines.same--> of 120<!--=engines.flights--> flights matched on final state fingerprint and score between V8 and QuickJS.
* `node tools/offline-test.ts` opened two windows from disk. At a mid-flight sample, the audience window was 0.3<!--=offline.behind--> seconds behind and finished with the same state fingerprint. The game made no<!--=offline.requests--> network requests.
* `npm test` reads QR codes of all 15 supported sizes with an independent decoder and sends flights through a link. `npm run e2e` shrinks, tilts and blurs a screenshot of the ranking, reads the code, opens the link in a fresh browser and finds the same sky with the same flight to beat. A physical phone remains untested.

## 7. Session after session

The [original software-rendered run](evidence/soak.json) recorded 230<!--=soak.sessions--> sessions before the race and coach additions. The browser stayed open through consecutive flights, results, name entry and rankings. The clock ran at 16 times normal speed with a forced graphics reset every tenth session. Run `node tools/soak.ts 230 16 10 evidence/soak-local.json` for the same settings on the current build. The process memory columns require Linux.

![What the soak test measured](evidence/soak.png)

| | After session 10<!--=soak.from.session--> | After session 230<!--=soak.to.session--> |
| --- | --- | --- |
| Memory of the script, after cleaning up | 4.1<!--=soak.from.heap--> MB | 4.6<!--=soak.to.heap--> MB |
| Elements on the page | 468<!--=soak.from.nodes--> | 467<!--=soak.to.nodes--> |
| Textures, targets and programs | 53<!--=soak.from.gl--> | 53<!--=soak.to.gl--> |
| Process of the page | 290<!--=soak.from.page--> MB | 294<!--=soak.to.page--> MB |
| Graphics process | 222<!--=soak.from.gpu--> MB | 223<!--=soak.to.gpu--> MB |

The original run logged 0<!--=soak.errors--> errors and 23<!--=soak.lost--> graphics resets.

A comparison of two simple pages with `node tools/leak.ts` showed graphics memory growth in the software rendering path. With vertex buffers, the observed growth was 2.0<!--=leak.buffer--> small allocations per frame. Above the tool’s threshold, the page using a texture showed none<!--=leak.texture--> and the game showed none<!--=leak.game-->. Other graphics drivers may behave differently.

## 8. Accidents at a booth

| What happens | Command | Result |
| --- | --- | --- |
| The test browser is killed just after a synthetic record is saved | `node tools/crash-test.ts 8` | 8<!--=crash.kept--> of 8<!--=crash.rounds--> flights still there after the restart |
| Local storage is cleared, leaving IndexedDB | same | Board rebuilt for 8<!--=crash.restored--> of 8<!--=crash.rounds--> |
| No network, opened from a local file | `node tools/offline-test.ts` | Game and second screen work |
| Served from a folder of a web site, then the network goes away | `node tools/host-test.ts` | Opens both times |
| The graphics context is lost in mid-flight | `node tools/soak.ts 20 24 5 evidence/soak-local.json` | Rebuilt, and the flight goes on |
| Emulated touch and mouse input, portrait layout, name filtering, inactivity, accidental taps, midnight and audio unlocking | `npm run e2e` | Passes |
| Slow graphics, a hiccup, a laptop that slept | `npm test` | The picture gets simpler, then better again |

## 9. Does it feel direct?

A mouse press counts immediately. A touch counts when the finger lifts, to allow aiming on glass. In the original small-window test at 60 frames per second, `node tools/latency.ts` measured 126<!--=latency.taps--> clicks. Time to the completed frame showing the cloud was 8<!--=latency.median--> ms at the median and 18<!--=latency.p95--> ms at the 95th percentile. The measurement excludes the display itself.

The script took 0.3<!--=script.median--> ms per frame at the median and 3.2<!--=script.p99--> ms at the 99th percentile. The game selects an initial quality level using the renderer name, then adjusts between five levels based on frame rate. In the software rendering test (`node tools/gpu.ts`), the lowest level cost 18%<!--=level0.share--> of the highest.

## 10. Racing on a laptop GPU

The [hardware run](evidence/hardware.json) used headless Chrome 159<!--=hardware.chrome--> on Apple M4 through Metal, with a 1920 × 1080 viewport. The browser was offline. One scripted flight raced another from a QR link. It lasted 46.7<!--=hardware.seconds--> seconds at normal speed and finished 7,515<!--=hardware.score--> to 5,776<!--=hardware.rival-->. Both scores and the player’s final state fingerprint matched the simulation. The adaptive graphics setting stayed at its starting level.

Across 2,791<!--=hardware.frames--> animation frame intervals, the median was 16.7<!--=hardware.median--> ms, the 95th percentile was 16.7<!--=hardware.p95--> ms and the longest gap was 199.9<!--=hardware.worst--> ms. These are browser callbacks on one machine. Display latency, touch response and a day of sustained load still need a test at a booth.

To reproduce, build the game and run `NINE_HARDWARE=1 node tools/hardware.ts`. If needed, set `CHROME_PATH` to an installed Chrome executable. The test checks the renderer name and refuses a known software renderer. `npm run e2e` also forces a graphics reset in both windows during a race and checks both flight states after recovery.

An accelerated test of consecutive flights exposed a problem. The onscreen keyboard was fading out while the title was already taking taps. The next visitor could hit an invisible letter. Hidden panels now become inert at once, and a browser test clicks through that exact spot during the fade. A [fresh run](evidence/soak-metal.json) completed 20<!--=handoff.sessions--> flights with 4<!--=handoff.resets--> forced graphics resets and 0<!--=handoff.errors--> errors.

```sh
NINE_HARDWARE=1 node tools/soak.ts 20 24 5 evidence/soak-metal.json
```

## 11. Can the audience rejoin a live race?

[The booth rehearsal](evidence/rehearsal/README.md) used the portable HTML file in an offline browser. During a scripted race the audience popup reloaded after the second tap. It recovered those taps over the live connection, then reached the pilot’s final score margin and flight fingerprint. A second drill forced a WebGL reset in each window. Further checks verified the invitation in this repository, the saved score after a coach replay and the contents of the crew’s downloaded CSV after a page reload.

The [WebStorm reporter output](evidence/rehearsal/webstorm.txt) and the [reproduction steps](docs/webstorm/README.md#run-the-booth-rehearsal) accompany the results. The pilot ran on a stepped clock to make the inputs reproducible. The audience window ran on its own clock. Each drill used a fresh browser context with network access disabled. No physical displays or visitor records were involved.

## 12. Does a webcam read a phone?

Whoever waits can fly on a phone and hold the code up to a camera. The [reader](src/ui/read-qr.ts) is our own, less than 500 lines, because the game carries no libraries. `node tools/camera.ts` holds up 400<!--=camera.count--> phones for each kind of hand in front of a [made-up camera](tools/camera-view.ts): tilted, turned, out of focus, noisy, with a lamp mirrored in the glass. An independent reader, [jsQR](https://github.com/cozmo/jsQR), sees the same pictures.

| Hand | Read in a single picture | jsQR |
| --- | --- | --- |
| Steady, up to 6° from straight | 100.0%<!--=camera.steady--> | 100.0%<!--=camera.steadyOther--> |
| Ordinary, up to 19° | 98.8%<!--=camera.ordinary--> | 97.0%<!--=camera.ordinaryOther--> |
| Hasty, up to 32°, out of focus and at a distance | 83.0%<!--=camera.hasty--> | 63.5%<!--=camera.hastyOther--> |

0<!--=camera.wrong--> codes were read wrongly. The game looks at about eight pictures a second, so a miss costs a tenth of a second. A look takes 14<!--=camera.ms--> ms and happens beside the game, in a worker.

These pictures were computed. They leave open how a cheap webcam copes with a dark hall. The [rehearsal](evidence/rehearsal/README.md) checks the whole way with a browser that plays the phone: from the code on the big screen to the phone, and from the phone through Chrome's camera to the board, with the same score on both ends.

## 13. What remains untested

* **Visitor response.** There is no recorded human playtest. The [booth guide](docs/PLAYTEST.md) suggests how to check comprehension, replay interest and time between pilots.
* **Venue conditions.** A physical touch screen, an actual second monitor and a loud hall remain untested.
* **Other browsers.** Firefox 162<!--=firefox.version--> and WebKit 2.52<!--=webkit.version--> played a scripted flight, read a flight off a phone’s code and showed both on the audience window with no<!--=firefox.errors--> errors (`node tools/other-browsers.ts`, a canvas stands in for the camera). The race between two screens and the recovery from lost graphics were only checked in Chrome. Safari itself remains untested.
* **Competition conditions.** Later visitors can learn the route by watching others. A fixed prize threshold or periodic change of sky can limit that advantage. The autopilot explores a limited set of plans and makes no guarantee of optimal play.
* **Language.** The callsign filter covers a short list of mostly English words. The crew can remove inappropriate names from the top of the board.
