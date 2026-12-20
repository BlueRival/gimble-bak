// The numbers of `npm run metrics`, as pure functions of the reports that vitest, ESLint and npm write.

import path from 'node:path';

/**
 * How each metric is judged. `better` says which way it improves; `info` is reported and never fails. The packed size
 * grows with the code, so it is reported; the stray file count is what catches a package that ships what it should not.
 * The test run time of one package is reported; what fails is the run time of all packages past `maxTotalTestMs`.
 */
export const metrics = [
  { metric: 'linesPct', better: 'higher' },
  { metric: 'branchesPct', better: 'higher' },
  { metric: 'tests', better: 'info' },
  { metric: 'testMs', better: 'info' },
  { metric: 'lintProblems', better: 'lower' },
  { metric: 'strayFiles', better: 'lower' },
  { metric: 'unpackedBytes', better: 'info' },
];

// The floors of the coding standard: a unit test tests one piece with mocks; a contract test, in `test/contract/`,
// wires real pieces together and may take longer.
const floors = [
  {
    metric: 'unitTestsPerSecond',
    min: 100,
    of: ({ tests, testMs, contractTests = 0, contractTestMs = 0 }) => [tests - contractTests, testMs - contractTestMs],
  },
  {
    metric: 'contractTestsPerSecond',
    min: 10,
    of: ({ contractTests = 0, contractTestMs = 0 }) => [contractTests, contractTestMs],
  },
];
const contractDir = `${path.sep}test${path.sep}contract${path.sep}`;
const maxTotalTestMs = 120_000;

const round = (value) => Math.round(value * 100) / 100;
const inside = (dir) => (file) => file.startsWith(dir + path.sep);
const percent = (covered, total) => (total === 0 ? 100 : round((covered / total) * 100));

function coverageOf(coverage, isMine) {
  const sums = { lines: [0, 0], branches: [0, 0] };
  for (const [file, summary] of Object.entries(coverage)) {
    if (!isMine(file)) continue;
    for (const kind of ['lines', 'branches']) {
      sums[kind][0] += summary[kind].covered;
      sums[kind][1] += summary[kind].total;
    }
  }
  return { linesPct: percent(...sums.lines), branchesPct: percent(...sums.branches) };
}

function countOf(files) {
  const results = files.flatMap((file) => file.assertionResults);
  const testMs = results.reduce((sum, { duration }) => sum + (duration ?? 0), 0);
  return [results.length, Math.round(testMs)];
}

/** The count and run time of the package's tests, and of its contract tests apart. */
function testsOf(tests, isMine) {
  const mine = tests.testResults.filter(({ name }) => isMine(name));
  const [count, testMs] = countOf(mine);
  const [contractTests, contractTestMs] = countOf(mine.filter(({ name }) => name.includes(contractDir)));
  return { tests: count, testMs, contractTests, contractTestMs };
}

function lintOf(lint, isMine) {
  const mine = lint.filter(({ filePath }) => isMine(filePath));
  return { lintProblems: mine.reduce((sum, file) => sum + file.errorCount + file.warningCount, 0) };
}

const metadata = new Set(['package.json', 'README.md', 'LICENSE', 'dist/cjs/package.json']);
// A file built from `src/<source>.ts` into one format directory: code, declarations and their source maps.
const builtFile = /^dist\/[^/]+\/(.+?)\.(?:js|cjs|d\.ts|d\.cts)(?:\.map)?$/;
// The source itself, which the source maps point at.
const sourceFile = /^src\/(.+)\.ts$/;

function strayOf(pack, sources) {
  const built = new Set(sources);
  const fromSource = (file) => builtFile.exec(file)?.[1] ?? sourceFile.exec(file)?.[1];
  const isExpected = (file) => metadata.has(file) || built.has(fromSource(file));
  return { strayFiles: (pack?.files ?? []).filter(({ path: file }) => !isExpected(file)).length };
}

/** The metrics of each package, keyed by package name. `sources` lists each package's `src` files without `.ts`. */
export function measure({ packages, coverage, tests, lint, packs, sources }) {
  const measured = {};
  for (const { name, dir } of packages) {
    const isMine = inside(dir);
    measured[name] = {
      ...coverageOf(coverage, isMine),
      ...testsOf(tests, isMine),
      ...lintOf(lint, isMine),
      ...strayOf(packs[name], sources[name] ?? []),
      unpackedBytes: packs[name]?.unpackedSize ?? 0,
    };
  }
  return measured;
}

function judge({ better }, bar, actual) {
  if (better === 'higher') return actual >= bar;
  if (better === 'lower') return actual <= bar;
  return true;
}

function rowsOf(name, recorded, measured) {
  const rows = metrics.map((rule) => {
    const bar = recorded[rule.metric];
    const actual = measured[rule.metric];
    return { name, metric: rule.metric, bar, actual, pass: judge(rule, bar, actual) };
  });
  for (const { metric, min, of } of floors) {
    const [count, ms] = of(measured);
    const perSecond = ms === 0 ? Infinity : Math.round((count * 1000) / ms);
    rows.push({ name, metric, bar: min, actual: perSecond, pass: perSecond >= min });
  }
  return rows;
}

/**
 * One row per metric of each package, then the test run time of all packages. A package on one side only is a failing
 * row. With `otherMachine`, the machine is not the one the limits were set for, so the total test run time is reported
 * and never fails; tests per second still does.
 */
export function compare(recorded, measured, { otherMachine = false } = {}) {
  const names = [...new Set([...Object.keys(recorded), ...Object.keys(measured)])].sort();
  const rows = names.flatMap((name) => {
    const before = recorded[name];
    const after = measured[name];
    if (before === undefined) return [{ name, metric: 'recorded', bar: 'yes', actual: 'no', pass: false }];
    if (after === undefined) return [{ name, metric: 'measured', bar: 'yes', actual: 'no', pass: false }];
    return rowsOf(name, before, after);
  });
  const total = Object.values(measured).reduce((sum, { testMs }) => sum + testMs, 0);
  const pass = otherMachine || total <= maxTotalTestMs;
  return [...rows, { name: 'all packages', metric: 'testMs', bar: maxTotalTestMs, actual: total, pass }];
}

function better({ better: way }, before, after) {
  if (before === undefined || way === 'info') return after;
  return way === 'higher' ? Math.max(before, after) : Math.min(before, after);
}

/** The recorded values moved to every measured value that is better. A new package is recorded as measured. */
export function improve(recorded, measured) {
  const next = {};
  for (const [name, after] of Object.entries(measured)) {
    const before = recorded[name] ?? {};
    const values = metrics.map((rule) => [rule.metric, better(rule, before[rule.metric], after[rule.metric])]);
    next[name] = Object.fromEntries(values);
  }
  return next;
}
