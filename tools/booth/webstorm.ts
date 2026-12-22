/**
 * Run the installed WebStorm Node.js reporter against the same tests as the
 * standalone rehearsal. No IDE binaries or reporter code ship with the game.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const root = process.env.WEBSTORM_HOME;
if (!root) throw new Error('Set WEBSTORM_HOME to the WebStorm installation directory containing plugins.');
const plugins = resolve(root, 'plugins');
const reporter = join(plugins, 'nodeJS', 'js', 'nodejs-test-runner-intellij', 'nodejsTestRunnerIntellijReporter.js');
const helpers = join(plugins, 'javascript-plugin', 'helpers', 'base-test-reporter');
if (!existsSync(reporter) || !existsSync(join(helpers, 'intellij-util.js'))) {
  throw new Error('WebStorm Node.js test reporter unavailable. Check WEBSTORM_HOME or use npm run rehearsal.');
}

mkdirSync('pictures/rehearsal', { recursive: true });
const out = 'pictures/rehearsal/webstorm.txt';
writeFileSync(out, '');
const child = spawn(process.execPath, [
  '--test', '--test-concurrency=1', `--test-reporter=${reporter}`, 'tools/booth/rehearsal.test.ts',
], {
  env: { ...process.env, _JETBRAINS_BASE_TEST_REPORTER_ABSOLUTE_PATH: helpers },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const status = new Promise<number>((ok, fail) => {
  child.once('error', fail);
  child.once('close', (code) => ok(code ?? 1));
});
const events: string[] = [];
// Suite and test URLs escape dots in the project path. File URLs leave them alone.
const escapedRoot = process.cwd().replaceAll('.', '\\.');
const source = createInterface({ input: child.stdout });
for await (const line of source) {
  console.log(line);
  if (line.startsWith('##teamcity[')) events.push(line.replaceAll(escapedRoot, '$PROJECT_DIR$').replaceAll(process.cwd(), '$PROJECT_DIR$'));
}
const code = await status;
if (code !== 0) process.exitCode = code;
else {
  const tests = events.filter((line) => line.startsWith('##teamcity[testFinished '));
  const started = events.filter((line) => line.startsWith('##teamcity[testStarted '));
  if (!tests.length || started.length !== tests.length || !events.includes('##teamcity[testingFinished]')) {
    throw new Error('The WebStorm reporter did not confirm the entire rehearsal.');
  }
  writeFileSync(out, events.join('\n') + '\n');
  console.log(`WebStorm recorded ${tests.length} tests. See ${out} and pictures/rehearsal/README.md`);
}
