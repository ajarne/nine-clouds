# Working on Nine Clouds

Guidance for people and coding agents (Junie, Claude Agent, Codex). Keep it short and true; update it with the code.

## What this is

A one-minute game for an event booth. `src/sim` is the game, everything else shows it. Two windows on one computer, no server, no
network, no library at run time. Phones in the queue fly the same game and hand their flights in as codes in front of a camera.

## Hard rules

1. **`src/sim` gives the same result everywhere.** No DOM, no clock, no `Math.random`, no `Math.sin` and relatives (browsers differ
   in the last digits; use `math.ts`). The second screen, replays and the QR code fly a flight again from its taps and rely on it.
   Check with `node tools/engines.ts`.
2. **Every number that decides how the game plays is in `src/sim/rules.ts`.** Changing one makes the table of skies and all
   measurements old. Then run `npm run skies`, `npm run bots`, `node tools/pace.ts`, `node tools/rules.ts` and `npm run docs`, and
   read what changed.
3. **No measured number in a document by hand.** Write `1.8<!--=novice.home-->` and run `npm run docs`. `npm test` fails when a number,
   a link or a command in a document is wrong. `node tools/docs.ts --facts` lists what can be quoted.
4. **Nothing on the screen may promise what has not been tried.** The mark for the first light (`lesson.ts`) and the sentence after a
   flight (`coach.ts`) are flown in the simulation before they are shown. Keep it that way.
5. **Every text fits on every screen.** New text, or longer text: `npm run layout`.
6. **No files for pictures or sounds, no library at run time.** Everything is made by code. No artwork, names or maps from any other
   game, and no logo. The names Cloud9 and JetBrains appear once, in the line that says this is fan-made.
7. **No vertex attributes.** Vertices live in textures (`Vertices` in `src/render/gl.ts`), because Chrome loses memory with every
   attribute and frame in one of its drawing paths. `node tools/leak.ts` shows it.
8. **What visitors type, and what a camera reads, is only ever put in as text**, never as HTML. A code is a claim: fly it before you
   believe it (`arrivals.ts`).
9. **The camera's picture stays where it is.** It is searched in a worker and thrown away. Nothing is recorded or sent.

## Commands

| | |
| --- | --- |
| Play while you work | `npm ci`, then `npm run dev` |
| Quick check | `npm run check` and `npm test` |
| The finished game | `npm run build`, then `npm run e2e` (once: `npx playwright-core install chromium`) |
| Offline booth rehearsal | `npm run rehearsal` after installing the browser. Review `pictures/rehearsal/README.md`. |
| Every text on every screen | `npm run layout` |
| Pictures of every state | `npm run pictures` |
| Does skill still pay? | `npm run bots` (about ten minutes) |
| Is a phone still read? | `node tools/camera.ts` after changing `read-qr.ts` |
| Numbers into the documents | `npm run docs` |

`npm run build` also writes `booth/nine-clouds.html`, the one file for the booth. Commit it with the change that caused it; CI compares.
The same commands are shared as run configurations in `.run/`.

## Where things are

| | |
| --- | --- |
| `src/sim/rules.ts` | every number that matters |
| `gen.ts`, `judge.ts`, `skies.ts` | boards, whether they are fair, and the table that came out |
| `field.ts`, `run.ts` | who could be seen when; one flight: `tap()`, `step()`, `score()` |
| `tempo.ts`, `lesson.ts`, `coach.ts` | how fast time runs, the mark for the first light, the sentence at the end |
| `bots.ts`, `planner.ts` | players from hopeless to very good |
| `src/sim/playback.ts` | Separate recordings for races and coach clips. Keep the player’s original taps and score untouched. |
| `src/render/recover.ts` | Restores the same view and scenery in both windows after a graphics reset. |
| `src/app.ts` | the states from title to ranking, input, what happens when |
| `src/render/stage.ts` | turns the state of a flight into a picture; no game logic |
| `src/render/renderer.ts`, `shaders.ts`, `pace.ts` | the picture itself, and how it gets simpler on a slow computer |
| `src/board/board.ts` | the second screen |
| `src/store/` | flights on disk, callsigns and filter, messages between the windows, flights in a link, flights that come in from phones |
| `src/ui/desk.ts` | the queue's strip: a code to scan and the camera. On the board if there is one, otherwise on the title screen |
| `src/ui/qr.ts`, `read-qr.ts` | write codes and read them from a camera; `read.worker.ts` keeps the reading away from the picture |
| `tools/` | builds, measures and photographs the game; results in `evidence/` |

## Conventions

* A board is 1600 by 900 units, whatever the screen. Time is ticks, 120 a second. `tempo.ts` decides how long a tick takes on the
  wall; the rules do not know.
* Gold is light, and the ninth cloud. Cyan is the squad. No other meaning for these two.
* Words: plain and short, for somebody who reads them once in a loud hall. Say what to do, then why. Players are "they" or have a name.
* TypeScript: strict, no `any`, only syntax that Node can strip. Comments say why.
