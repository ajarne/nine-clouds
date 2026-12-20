# A guest’s flight

## Original proposal

When a guest flies at the booth, the crew can make that flight the one to beat. The original idea was to compare a live score with the pinned guest’s score on the audience screen. Draw thin outlines of the guest’s clouds and announce each lead change.

## What shipped

[Challenge a friend](../../README.md#play-a-round) also works between ordinary visitors. The pilot and audience see a live points margin. Both screens keep the rival’s clouds hidden to preserve the placement decision. Each handoff lasts one flight, leaving the crew’s guest setting intact.

[Playback](../../src/sim/playback.ts) replays the rival’s taps at the current simulation tick. The [audience window](../../src/board/board.ts) receives a rival with each race and uses the same [margin display](../../src/ui/race.ts) as the pilot. At the end, both windows compare final scores even if one pilot lost the last glider early.

The [playback tests](../../tests/playback.test.ts) compare simulated flights. The [browser checks](../../tools/e2e.ts) exercise the handoff and a graphics reset in each window.
