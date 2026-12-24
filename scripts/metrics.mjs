// `npm run metrics`: measures every package and compares it with metrics.json. Exits 1 when a metric got worse.
// `npm run metrics -- --update` also moves each recorded value to the measured one where it improved.
// `npm run metrics -- --other-machine` reports the test run time without failing on it: CI runs on machines other than
// the one that recorded the bars.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compare, improve, measure } from './measure.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, '.cache', 'metrics');
const recordedFile = path.join(root, 'metrics.json');

const run = (command, args) =>
  execFileSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: 'pipe' });
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function workspaces() {
  return JSON.parse(run('npm', ['query', '.workspace'])).map(({ name, location }) => ({
    name,
    dir: path.join(root, location),
  }));
}

function lintJson() {
  try {
    return run('npx', ['oxlint', '--format', 'json']);
  } catch (error) {
    // oxlint exits 1 when it finds a problem; the report is still on stdout.
    if (typeof error.stdout === 'string' && error.stdout.startsWith('{')) return error.stdout;
    throw error;
  }
}

/** The file of each lint problem, once for every problem in it. */
const lintReport = () => JSON.parse(lintJson()).diagnostics.map(({ filename }) => path.resolve(root, filename));

function packReports(packages) {
  const packs = {};
  for (const { name } of packages) {
    const [report] = JSON.parse(run('npm', ['pack', '--dry-run', '--json', '--workspace', name]));
    packs[name] = report;
  }
  return packs;
}

/** The `.ts` files under each package's `src`, as paths without the extension. */
function sourceLists(packages) {
  const sources = {};
  for (const { name, dir } of packages) {
    const files = readdirSync(path.join(dir, 'src'), { recursive: true }).map((file) => file.split(path.sep).join('/'));
    sources[name] = files
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
      .map((file) => file.slice(0, -3));
  }
  return sources;
}

function table(rows) {
  const lines = rows.map(({ name, metric, bar, actual, pass }) =>
    [name, metric, String(bar), String(actual), pass ? 'pass' : 'FAIL'].join(' | '),
  );
  return ['package | metric | bar | actual | result', ...lines].join('\n');
}

mkdirSync(out, { recursive: true });
const testsFile = path.join(out, 'tests.json');
run('npx', [
  'vitest',
  'run',
  '--coverage',
  '--coverage.reportsDirectory',
  out,
  '--reporter',
  'json',
  '--outputFile',
  testsFile,
]);
// packages/gimble has no code of its own to measure: it passes on what @gimble/server exports.
const packages = workspaces().filter(({ dir }) => existsSync(path.join(dir, 'src')));
run('npm', ['run', 'build']);
const measured = measure({
  packages,
  coverage: readJson(path.join(out, 'coverage-summary.json')),
  tests: readJson(testsFile),
  lint: lintReport(),
  packs: packReports(packages),
  sources: sourceLists(packages),
});
// The `repository` block belongs to `npm run metrics:repository`; it is kept as it is.
const { repository, ...recorded } = readJson(recordedFile);
const rows = compare(recorded, measured, { otherMachine: process.argv.includes('--other-machine') });
console.log(table(rows));
if (process.argv.includes('--update')) {
  const next = repository === undefined ? improve(recorded, measured) : { ...improve(recorded, measured), repository };
  writeFileSync(recordedFile, JSON.stringify(next, null, 2) + '\n');
  console.log('metrics.json now holds every value that improved.');
}
const failed = rows.filter(({ pass }) => !pass).length;
if (failed > 0) {
  console.log(`${failed} check(s) failed. A metric that got worse is fixed, or reported for approval.`);
  process.exitCode = 1;
}
