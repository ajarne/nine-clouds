# Another language

## Proposed experiment

The game speaks English. Give it a second language, chosen in the booth settings, so that a booth in another country can use it.

## What it should do

* All texts that players and crew can see move into one file, `src/ui/words.ts`, one object per language with the same keys. TypeScript
  refuses a language with a missing key.
* A line "Language" in the settings. The choice is kept, and the second screen follows.
* The language of the browser is the first guess.

## Watch out

* Sentences are built in `src/sim/coach.ts` from numbers and parts ("four of five get home"). Parts do not translate. Let each language
  build its own sentences from the same facts.
* The word filter (`src/store/names.ts`) knows mostly English words.
* The typefaces contain Latin letters, accents included. Check before you promise more.

## Done when

* `tools/layout.ts` measures every screen in every language and finds nothing. Adjust the style sheet to fit longer words while preserving the meaning of each sentence.
* A unit test walks through all keys of all languages and finds none empty and none equal to the English one by accident.
* A fluent speaker has reviewed every text.
* `npm test` and `npm run e2e` pass.
