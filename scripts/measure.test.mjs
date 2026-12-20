import { describe, expect, it } from 'vitest';
import { compare, improve, measure } from './measure.mjs';

const root = '/repo';
const packages = [{ name: 'gimble', dir: '/repo/packages/core' }];

const coverage = {
  total: {},
  '/repo/packages/core/src/a.ts': { lines: { total: 100, covered: 90 }, branches: { total: 10, covered: 9 } },
  '/repo/packages/core/src/b.ts': { lines: { total: 100, covered: 100 }, branches: { total: 0, covered: 0 } },
  '/repo/packages/core-extra/src/c.ts': { lines: { total: 100, covered: 0 }, branches: { total: 10, covered: 0 } },
};
const assertion = (duration) => ({ duration });
const tests = {
  testResults: [
    { name: '/repo/packages/core/test/unit/a.test.ts', assertionResults: [assertion(2), assertion(3)] },
    { name: '/repo/packages/core/test/unit/b.test.ts', assertionResults: [assertion(null)] },
    { name: '/repo/packages/core/test/contract/c.test.ts', assertionResults: [assertion(4)] },
    { name: '/repo/eslint-rules/x.test.mjs', assertionResults: [assertion(50)] },
  ],
};
const lint = [
  { filePath: '/repo/packages/core/src/a.ts', errorCount: 1, warningCount: 2 },
  { filePath: '/repo/eslint.config.mjs', errorCount: 4, warningCount: 0 },
];
const files = (...paths) => paths.map((p) => ({ path: p }));
const packs = {
  gimble: {
    unpackedSize: 5000,
    files: files(
      'package.json',
      'README.md',
      'LICENSE',
      'dist/cjs/package.json',
      'dist/esm/a.js',
      'dist/esm/a.js.map',
      'dist/esm/a.d.ts',
      'dist/esm/a.d.ts.map',
      'dist/cjs/sub/b.js',
      'dist/cjs/sub/b.d.ts',
    ),
  },
};
const sources = { gimble: ['a', 'sub/b'] };

const recorded = {
  gimble: { linesPct: 95, branchesPct: 90, tests: 4, testMs: 9, lintProblems: 3, strayFiles: 0, unpackedBytes: 5000 },
};
const contractLayer = { contractTests: 1, contractTestMs: 4 };

describe('measure', () => {
  it('sums each package from the files under its directory only, and its contract tests apart', () => {
    expect(measure({ packages, coverage, tests, lint, packs, sources })).toEqual({
      gimble: { ...recorded.gimble, ...contractLayer },
    });
  });

  it('counts a package with no branches as fully covered', () => {
    const only = { total: {}, '/repo/packages/core/src/b.ts': coverage['/repo/packages/core/src/b.ts'] };
    expect(measure({ packages, coverage: only, tests, lint, packs, sources }).gimble?.branchesPct).toBe(100);
  });

  it('counts each packed file that is not a built source, the package metadata, the readme or the license', () => {
    const extra = files('dist/esm/a.test.js', 'dist/esm/c.js', 'src/c.ts', 'tsconfig.json', 'dist/.tsbuildinfo');
    const withExtra = { gimble: { ...packs.gimble, files: [...packs.gimble.files, ...extra] } };
    expect(measure({ packages, coverage, tests, lint, packs: withExtra, sources }).gimble?.strayFiles).toBe(5);
  });

  it('expects the sources that the source maps point at', () => {
    const withSources = {
      gimble: { ...packs.gimble, files: [...packs.gimble.files, ...files('src/a.ts', 'src/sub/b.ts')] },
    };
    expect(measure({ packages, coverage, tests, lint, packs: withSources, sources }).gimble?.strayFiles).toBe(0);
  });
});

describe('compare', () => {
  it('passes what holds and fails what got worse', () => {
    const measured = { gimble: { ...recorded.gimble, linesPct: 94.99, lintProblems: 2 } };
    const rows = compare(recorded, measured);
    expect(rows.filter(({ pass }) => !pass).map(({ metric }) => metric)).toEqual(['linesPct']);
  });

  it('fails the test run time only when all packages together take more than 2 minutes', () => {
    const timed = (one, other) =>
      compare(
        { gimble: recorded.gimble, other: recorded.gimble },
        {
          gimble: { ...recorded.gimble, tests: 9000, testMs: one },
          other: { ...recorded.gimble, tests: 9000, testMs: other },
        },
      );
    expect(timed(60_000, 60_000).every(({ pass }) => pass)).toBe(true);
    expect(timed(60_000, 60_001).filter(({ pass }) => !pass)).toEqual([
      { name: 'all packages', metric: 'testMs', bar: 120_000, actual: 120_001, pass: false },
    ]);
  });

  it('reports the test run time without failing on it when the bars were recorded on another machine', () => {
    const slower = { gimble: { ...recorded.gimble, tests: 20_000, testMs: 130_000 } };
    expect(compare(recorded, slower, { otherMachine: true }).every(({ pass }) => pass)).toBe(true);
    const slow = { gimble: { ...recorded.gimble, tests: 3, testMs: 31 } };
    const floor = compare(recorded, slow, { otherMachine: true }).find(({ metric }) => metric === 'unitTestsPerSecond');
    expect(floor).toMatchObject({ pass: false });
  });

  const floors = (measured) =>
    compare(recorded, { gimble: { ...recorded.gimble, ...measured } })
      .filter(({ metric }) => metric.endsWith('TestsPerSecond'))
      .map(({ metric, bar, actual, pass }) => [metric, bar, actual, pass]);

  it('holds unit tests to 100 tests per second and contract tests to 10, each on its own', () => {
    expect(floors({ tests: 13, testMs: 1080, contractTests: 3, contractTestMs: 300 })).toEqual([
      ['unitTestsPerSecond', 100, 13, false],
      ['contractTestsPerSecond', 10, 10, true],
    ]);
    expect(floors({ tests: 13, testMs: 499, contractTests: 3, contractTestMs: 400 })).toEqual([
      ['unitTestsPerSecond', 100, 101, true],
      ['contractTestsPerSecond', 10, 8, false],
    ]);
  });

  it('passes a layer that has no tests', () => {
    expect(floors({ tests: 1, testMs: 1, contractTests: 0, contractTestMs: 0 })).toEqual([
      ['unitTestsPerSecond', 100, 1000, true],
      ['contractTestsPerSecond', 10, Infinity, true],
    ]);
  });

  it('fails a package that is measured but not recorded, and one that is recorded but gone', () => {
    expect(compare({}, recorded).some(({ pass }) => !pass)).toBe(true);
    expect(compare(recorded, {}).some(({ pass }) => !pass)).toBe(true);
  });

  it('reports the test count and the packed size without failing on them', () => {
    const changed = compare(recorded, { gimble: { ...recorded.gimble, tests: 1, unpackedBytes: 9000 } });
    expect(changed.every(({ pass }) => pass)).toBe(true);
  });

  it('fails a package with a stray file', () => {
    const rows = compare(recorded, { gimble: { ...recorded.gimble, strayFiles: 1 } });
    expect(rows.filter(({ pass }) => !pass).map(({ metric }) => metric)).toEqual(['strayFiles']);
  });
});

describe('improve', () => {
  it('keeps the better of each value, and the measured test count', () => {
    const measured = { gimble: { ...recorded.gimble, linesPct: 97, branchesPct: 80, tests: 4, testMs: 3 } };
    expect(improve(recorded, measured)).toEqual({
      gimble: { ...recorded.gimble, linesPct: 97, tests: 4, testMs: 3 },
    });
  });

  it('records the measured packed size, which may grow with the code', () => {
    expect(improve(recorded, { gimble: { ...recorded.gimble, unpackedBytes: 9000 } })).toEqual({
      gimble: { ...recorded.gimble, unpackedBytes: 9000 },
    });
  });

  it('records a new package as measured', () => {
    expect(improve({}, recorded)).toEqual(recorded);
  });
});
