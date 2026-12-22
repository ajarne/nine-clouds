# How an invisible Y stole the next pilot’s turn

In an accelerated booth test, a simulated visitor tapped the title and nothing happened. The previous pilot’s keyboard was fading out, and the next tap still hit the letter Y.

That detail matters for a game built around one exchange. A pilot saves a flight, presses **Challenge a friend** and passes the screen to the next person. The next tap has to start the race.

## Who did what

* **Claude agents** built the original game, including its simulation, procedural graphics, audio, browser tests and portable HTML file. The original development environment used Linux and software graphics.
* **OpenAI Codex** extended the game with the handoff, the live score comparison on both screens and a replay of the coach’s suggestion. It added tests, ran the browser on an Apple M4 with hardware acceleration, reviewed the WebStorm findings and changed the code.
* **JetBrains WebStorm** provided command-line code inspections and the Node.js test reporter used for the booth rehearsal. The [inspection record](docs/webstorm/README.md) includes the original XML reports, project profile, repeatable command and selected lines from the final run.

## Reproducing a lost tap

The [repeated flight test](tools/soak.ts) drives the title, name entry and ranking at accelerated speed. To isolate the missed tap, a [browser test](tools/e2e.ts) finds the live Y key, checks what the browser would hit at its centre, closes the keyboard and clicks the exact same spot while the keyboard fades.

Hidden panels now become inert as soon as they close. The test requires the new flight to start with all nine clouds available. A [fresh run](evidence/soak-metal.json) at 24 times normal speed completed 20<!--=handoff.sessions--> flights with 4<!--=handoff.resets--> forced graphics resets and 0<!--=handoff.errors--> errors.

## Two windows, one race

A newcomer can pause at the first lesson while a returning pilot flies straight through. Both windows now use [the simulation tick](src/sim/playback.ts) to compare pilots at the same bend in the route. Neither window shows where the rival tapped.

WebStorm [flagged duplicate code](docs/webstorm/DuplicatedCode.xml) in the two windows. Both had their own instructions for rebuilding the scene after a WebGL reset. A future change to either copy could leave the other screen showing a different sky. The new [shared routine](src/render/recover.ts) restores the view, sky, double-stop flashes and adaptive quality settings, leaving both pilots’ clocks alone.

The [recovery test](tools/e2e.ts) forces a reset in each window, even with two taps in the same tick. It checks the pilots’ state fingerprints, graphics resource counts and final margin. Repeating the inspections also caught an unused helper after the first cleanup. [Both selected inspections passed](docs/webstorm/verified.txt).

## What happens if the audience window reloads?

A test can pass while quietly giving both screens information a real booth would have lost. One of the early recovery checks fed messages directly to the audience window. That makes a precise test for repeated taps, but it bypasses the connection between windows.

The [booth rehearsal](tools/booth/rehearsal.test.ts) opens the audience window through the crew controls in an offline browser. During a race, the test reloads the audience window. The new window has to request the flight, recover the previous taps and catch up using the actual game messages.

In the [recorded run](evidence/rehearsal/README.md), both windows recovered the same finishing margin and the flight fingerprints matched. The queue drill takes a phone flight back through a simulated webcam. It checks the replay fingerprint against the phone and counts the score once. The other drills cover a shared flight link, WebGL resets, the coach and handoff, and the crew’s CSV export. WebStorm’s own Node.js test reporter emitted the [suite and test events with source locations](evidence/rehearsal/webstorm.txt). The crew gets a separate checklist for the venue.

## Fifteen people wait

One plays, fifteen wait. The usual answer is a server: phones join a room, and the booth is lost when the hall's Wi-Fi is. A flight in this game is a sky and at most nine taps. That fits into a code, so the queue can carry its flights to the booth in its hands.

Claude wrote the reader for these codes without a library. Its own tests would have been worth little, because the same agent had written the codes. So [jsQR](https://github.com/cozmo/jsQR), somebody else's reader, looks at the same 1,200 [made-up camera pictures](tools/camera-view.ts), tilted, blurred and with a lamp in the glass. In a hasty hand it reads 63.5%<!--=camera.hastyOther--> of them, ours 83.0%<!--=camera.hasty-->.

Then the [rehearsal](tools/booth/rehearsal.test.ts) got a seventh drill with nothing in it but codes. jsQR scans a screenshot of the big screen. A second browser opens what it says, flies and photographs its own screen. That picture is tilted in front of Chrome's camera, and the flight has to arrive on the board with the score that the phone showed. The first version of that drill failed, and rightly: phone and booth shared a browser, so the board had heard of the flight before anybody held anything up.

## Let the player check the advice

The first tutorial once put a ring in the middle of a lit stretch of route. Following it immediately failed on 187<!--=mark.before--> of 366<!--=skies.count--> skies because the cloud expired too soon. The [timing check](tools/pace.ts) tries the mark throughout its visible window. The revised mark failed on 0<!--=mark.wrong--> tested skies.

The same principle shaped the replay. The [coach](src/sim/coach.ts) tries changing a single cloud and simulates the full flight. If a change helps, **Replay tip** lets the player watch the original and the alternative. The [handoff test](tools/e2e.ts) tries to save the better version while the clip is playing. Only the original score reaches the board.

One hard case became its own [WebStorm drill](evidence/rehearsal/README.md). Every cloud stopped at least one beam and a glider still fell. Codex tested whether a cloud credited with a stop could do more elsewhere. Re-aiming tap nine at the same instant [saves the fifth glider](evidence/rehearsal/reaim.jpg). The drill checks the replay and the player’s original 6,195 points.

| Your flight | Coach adds one cloud |
| --- | --- |
| ![A glider enters a beam in the second sky](docs/images/before.jpg) | ![The extra cloud shelters the glider](docs/images/coach.jpg) |

[Try the race](README.md#try-a-race-on-your-own) or reproduce both pictures with `node tools/race-film.ts` after building. Both demo pilots use scripted taps. The [measurements](EVIDENCE.md) show how the game behaved under test. Whether visitors understand the second light or ask for another turn still needs a [booth playtest](docs/PLAYTEST.md).
