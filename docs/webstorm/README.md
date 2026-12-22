# WebStorm inspection record

WebStorm 2026.3.2 for Apple silicon ran its command-line `inspect.sh` on [the source directory](../../src). The [Playbook profile](../../.idea/inspectionProfiles/Playbook.xml) explicitly enables duplicate detection. The [project script](inspect.sh) checks that the two inspections below were available and reads their XML reports.

## Findings and changes

| Initial WebStorm report | Changes in this revision |
| --- | --- |
| [DuplicatedCode.xml](DuplicatedCode.xml) | [Game](../../src/app.ts) and [audience](../../src/board/board.ts) both rebuilt the sky, effects and quality settings after losing a graphics context. [Recovery](../../src/render/recover.ts) now owns that sequence and [Stage](../../src/render/stage.ts) sets up the sky. Two copies of the triangle normal calculation now share [faceNormal](../../src/render/mesh.ts). |
| [JSUnusedGlobalSymbols.xml](JSUnusedGlobalSymbols.xml) | The unused `dispose` method now releases graphics resources on [page exit](../../src/render/recover.ts) unless the page is cached or its context is already lost. Unused simulation helpers were removed. A follow-up scan also caught `clamp`, left unused after removing `smooth01`. |

The XML files are the initial reports. Line numbers refer to the source before the edits. [Selected lines from the final run](verified.txt) include the version, profile, relevant source files and both results. Local paths and unrelated log output are omitted. The last two lines come from the project script. Both named inspections returned no findings on the final scan. This check covers those two inspections only.

## Reproduce

On macOS with WebStorm installed in Applications, run these commands at the repository root. Adjust `WEBSTORM_INSPECT` if installed elsewhere.

```sh
export WEBSTORM_INSPECT="/Applications/WebStorm.app/Contents/bin/inspect.sh"
sh docs/webstorm/inspect.sh
```

Each run writes fresh reports in the temporary directory printed on startup. A missing inspection or a new finding in either check makes the script exit with an error.

For the behavioural check, follow the [build and browser setup](../../README.md#run-from-source) and run `node tools/e2e.ts recover`. The [test](../../tools/e2e.ts) resets WebGL in each window during a race and compares the state fingerprints of both pilots before and after each reset. It then checks that the windows agree on the final flight and the margin.

## Run the booth rehearsal

The [rehearsal](../../tools/booth/rehearsal.test.ts) tests the handoff in the portable file and a live audience popup. It uses Node’s test runner and one Playwright browser. The tests read the demo flight in [the game README](../../README.md#try-a-race-on-your-own), so a broken invitation can fail the rehearsal.

From the game directory, install dependencies and the test browser once.

```sh
npm ci
npx playwright-core install chromium
```

Choose **Booth rehearsal** in the [shared run configurations](../../.run/) for the standalone command, `npm run rehearsal`. It builds the game and writes a report to `pictures/rehearsal/README.md`. Open the report to see per-drill timings, screenshots, the exact file fingerprint and the crew’s checklist for the actual venue.

### Use the installed WebStorm reporter

The [reporter launcher](../../tools/booth/webstorm.ts) asks Node to use the reporter bundled with WebStorm. Set `WEBSTORM_HOME` to the directory containing `plugins`. For a standard macOS installation, run the following in a terminal.

```sh
export WEBSTORM_HOME="/Applications/WebStorm.app/Contents"
npm run rehearsal:webstorm
```

The launcher streams the reporter’s TeamCity-format events to the terminal. It checks the test counts and completion event after a successful run. A failing test exits with an error. On success, the transcript in `pictures/rehearsal/webstorm.txt` replaces the project path with `$PROJECT_DIR$`. This integration uses the reporter layout in WebStorm 2026.3.2. If a different version moves the files, the standalone command still runs the drills.

To repeat just the audience reconnect check after a build, run this from the project root.

```sh
node --test --test-name-pattern="Reconnect the audience" tools/booth/rehearsal.test.ts
```

A filtered run leaves an incomplete checklist. Run the full suite again before opening the booth.

### Recorded run

WebStorm 2026.3.2’s bundled Node.js reporter ran from the command line on Apple silicon. The [event transcript](../../evidence/rehearsal/webstorm.txt) contains the suite, seven tests and their source locations. The browser was headless Chrome with `NINE_HARDWARE=1` and `CHROME_PATH` set to the installed executable. The reporter ran locally. No IDE window, TeamCity server or physical booth was used for this run.

It is from 20 December 2026. The seventh drill, a flight from a phone, came two days later. The [current report](../../evidence/rehearsal/README.md) has all seven, from the standalone command and with the fingerprint of the file in `booth/`.
