import { describe, expect, it } from 'vitest';
import { compare, improve, measure } from './measure.mjs';

const root = '/repo';
const packages = [{ name: 'trailboss', dir: '/repo/packages/core' }];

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
    { name: '/repo/eslint-rules/x.test.mjs', assertionResults: [assertion(50)] },
  ],
};
const lint = [
  { filePath: '/repo/packages/core/src/a.ts', errorCount: 1, warningCount: 2 },
  { filePath: '/repo/eslint.config.mjs', errorCount: 4, warningCount: 0 },
];
const files = (...paths) => paths.map((p) => ({ path: p }));
const packs = {
  trailboss: {
    unpackedSize: 5000,
    files: files('package.json', 'README.md', 'LICENSE', 'dist/cjs/package.json', 'dist/esm/a.js', 'dist/esm/a.js.map',
      'dist/esm/a.d.ts', 'dist/esm/a.d.ts.map', 'dist/cjs/sub/b.js', 'dist/cjs/sub/b.d.ts'),
  },
};
const sources = { trailboss: ['a', 'sub/b'] };

const recorded = {
  trailboss: { linesPct: 95, branchesPct: 90, tests: 3, testMs: 5, lintProblems: 3, strayFiles: 0, unpackedBytes: 5000 },
};

describe('measure', () => {
  it('sums each package from the files under its directory only', () => {
    expect(measure({ packages, coverage, tests, lint, packs, sources })).toEqual(recorded);
  });

  it('counts a package with no branches as fully covered', () => {
    const only = { total: {}, '/repo/packages/core/src/b.ts': coverage['/repo/packages/core/src/b.ts'] };
    expect(measure({ packages, coverage: only, tests, lint, packs, sources }).trailboss?.branchesPct).toBe(100);
  });

  it('counts each packed file that is not a built source, the package metadata, the readme or the license', () => {
    const extra = files('dist/esm/a.test.js', 'dist/esm/c.js', 'src/a.ts', 'tsconfig.json', 'dist/.tsbuildinfo');
    const withExtra = { trailboss: { ...packs.trailboss, files: [...packs.trailboss.files, ...extra] } };
    expect(measure({ packages, coverage, tests, lint, packs: withExtra, sources }).trailboss?.strayFiles).toBe(5);
  });
});

describe('compare', () => {
  it('passes what holds and fails what got worse', () => {
    const measured = { trailboss: { ...recorded.trailboss, linesPct: 94.99, lintProblems: 2 } };
    const rows = compare(recorded, measured);
    expect(rows.filter(({ pass }) => !pass).map(({ metric }) => metric)).toEqual(['linesPct']);
  });

  it('allows the test run time to double before it fails, because timing varies between runs', () => {
    const slower = (testMs) => compare(recorded, { trailboss: { ...recorded.trailboss, testMs } });
    expect(slower(10).every(({ pass }) => pass)).toBe(true);
    expect(slower(11).find(({ metric }) => metric === 'testMs')?.pass).toBe(false);
  });

  it('fails a package below 100 tests per second', () => {
    const slow = { trailboss: { ...recorded.trailboss, tests: 3, testMs: 31 } };
    const rows = compare({ trailboss: { ...recorded.trailboss, testMs: 100 } }, slow);
    expect(rows.find(({ metric }) => metric === 'testsPerSecond')).toMatchObject({ pass: false });
  });

  it('fails a package that is measured but not recorded, and one that is recorded but gone', () => {
    expect(compare({}, recorded).some(({ pass }) => !pass)).toBe(true);
    expect(compare(recorded, {}).some(({ pass }) => !pass)).toBe(true);
  });

  it('reports the test count and the packed size without failing on them', () => {
    const changed = compare(recorded, { trailboss: { ...recorded.trailboss, tests: 1, unpackedBytes: 9000 } });
    expect(changed.every(({ pass }) => pass)).toBe(true);
  });

  it('fails a package with a stray file', () => {
    const rows = compare(recorded, { trailboss: { ...recorded.trailboss, strayFiles: 1 } });
    expect(rows.filter(({ pass }) => !pass).map(({ metric }) => metric)).toEqual(['strayFiles']);
  });
});

describe('improve', () => {
  it('keeps the better of each value, and the measured test count', () => {
    const measured = { trailboss: { ...recorded.trailboss, linesPct: 97, branchesPct: 80, tests: 4, testMs: 3 } };
    expect(improve(recorded, measured)).toEqual({
      trailboss: { ...recorded.trailboss, linesPct: 97, tests: 4, testMs: 3 },
    });
  });

  it('records the measured packed size, which may grow with the code', () => {
    expect(improve(recorded, { trailboss: { ...recorded.trailboss, unpackedBytes: 9000 } })).toEqual({
      trailboss: { ...recorded.trailboss, unpackedBytes: 9000 },
    });
  });

  it('records a new package as measured', () => {
    expect(improve({}, recorded)).toEqual(recorded);
  });
});
