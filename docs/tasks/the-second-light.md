# The second light

## Proposed experiment

After the first successful cloud the game can say “Eight clouds left. You pick the spots now.” A newcomer has to find the next crossing while the squad keeps flying.

Try a visual cue that clarifies the second decision on a first flight only. Keep the choice of placement with the player. Compare two or three variants against the current game using the same sky and sequence of taps.

## Start here

`guide()` and `marking` in `src/app.ts`, `lesson.ts` for what may be promised, `cursor()` and `press()` in `src/render/stage.ts` for what
a hint can look like. `nine.start()` in the console of the browser starts a flight.

## What to leave alone

* Nothing under `src/sim` that changes a flight. `npm run bots` must give the same table as before.
* Leave the existing behaviour for repeat flights unchanged.

## Done when

Look at pictures of the first 15 seconds, one every half second, for a pilot who taps correctly, a pilot who taps early and a pilot who does nothing. Ask the following questions for each picture.

* Is there at most one thing that asks for attention?
* Can it be read from three metres away?
* Does the cue make the next decision clearer?
* Is it true in this sky? If a place is marked, the simulation has tried it.

And `npm test`, `npm run layout` and `npm run e2e` pass.
