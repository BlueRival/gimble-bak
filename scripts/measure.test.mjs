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
const packs = { trailboss: { unpackedSize: 5000 } };

const recorded = {
  trailboss: { linesPct: 95, branchesPct: 90, tests: 3, testMs: 5, lintProblems: 3, unpackedBytes: 5000 },
};

describe('measure', () => {
  it('sums each package from the files under its directory only', () => {
    expect(measure({ root, packages, coverage, tests, lint, packs })).toEqual({
      trailboss: { linesPct: 95, branchesPct: 90, tests: 3, testMs: 5, lintProblems: 3, unpackedBytes: 5000 },
    });
  });

  it('counts a package with no branches as fully covered', () => {
    const only = { total: {}, '/repo/packages/core/src/b.ts': coverage['/repo/packages/core/src/b.ts'] };
    expect(measure({ root, packages, coverage: only, tests, lint, packs }).trailboss?.branchesPct).toBe(100);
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

  it('reports the test count without failing on it', () => {
    const fewer = compare(recorded, { trailboss: { ...recorded.trailboss, tests: 1 } });
    expect(fewer.find(({ metric }) => metric === 'tests')).toMatchObject({ pass: true });
  });
});

describe('improve', () => {
  it('keeps the better of each value, and the measured test count', () => {
    const measured = { trailboss: { ...recorded.trailboss, linesPct: 97, branchesPct: 80, tests: 4, testMs: 3 } };
    expect(improve(recorded, measured)).toEqual({
      trailboss: { ...recorded.trailboss, linesPct: 97, tests: 4, testMs: 3 },
    });
  });

  it('records a new package as measured', () => {
    expect(improve({}, recorded)).toEqual(recorded);
  });
});
