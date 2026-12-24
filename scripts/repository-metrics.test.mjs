import { describe, expect, it } from 'vitest';
import { compareRepository, improveRepository, measureRepository, outageOf } from './repository-metrics.mjs';

const audit = { metadata: { vulnerabilities: { info: 0, low: 1, moderate: 0, high: 1, critical: 0, total: 2 } } };
const scorecard = { date: '2026-12-20T06:28:03Z', score: 7.1, checks: [] };
const release = { mergedAt: '2026-12-20T06:27:00Z', publishedAt: '2026-12-20T06:32:03Z' };
const reports = { audit, scorecard, release };

const notMeasured = { exampleMetric: 'its service does not know the project yet' };
const recorded = { vulnerabilities: 0, scorecardScore: 7, releaseMinutes: 5, notMeasured };

describe('measureRepository', () => {
  it('takes the vulnerability total, the Scorecard score and the minutes from merge to published', () => {
    expect(measureRepository(reports)).toEqual({ vulnerabilities: 2, scorecardScore: 7.1, releaseMinutes: 5.1 });
  });

  it('refuses a report without the number it should hold, and names it', () => {
    expect(() => measureRepository({ ...reports, audit: { message: 'offline' } })).toThrow(/npm audit/);
    expect(() => measureRepository({ ...reports, scorecard: { error: 'not found' } })).toThrow(/Scorecard/);
    expect(() => measureRepository({ ...reports, release: { mergedAt: 'x', publishedAt: '' } })).toThrow(/release/);
  });
});

describe('a Scorecard service that does not answer', () => {
  const down = { ...reports, scorecard: { unavailable: 'https://example.com answered 404.' } };

  it('is told apart from a request of ours that is wrong', () => {
    expect([404, 500, 503].map(outageOf)).toEqual([true, true, true]);
    expect([400, 401, 403].map(outageOf)).toEqual([false, false, false]);
  });

  it('leaves the score out, passes it, and keeps the recorded one', () => {
    const measured = measureRepository(down);
    expect(measured).toEqual({ vulnerabilities: 2, releaseMinutes: 5.1 });
    expect(compareRepository(recorded, measured)[1]).toMatchObject({ metric: 'scorecardScore', bar: 7, pass: true });
    expect(improveRepository(recorded, measured).scorecardScore).toBe(7);
  });

  it('still fails another metric that got worse', () => {
    expect(compareRepository(recorded, measureRepository(down))[0]?.pass).toBe(false);
  });
});

describe('compareRepository', () => {
  it('passes what holds and fails what got worse', () => {
    const rows = compareRepository(recorded, { vulnerabilities: 1, scorecardScore: 7.5, releaseMinutes: 4 });
    expect(rows.map(({ metric, pass }) => [metric, pass])).toEqual([
      ['vulnerabilities', false],
      ['scorecardScore', true],
      ['releaseMinutes', true],
    ]);
    expect(rows[0]).toMatchObject({ name: 'repository', bar: 0, actual: 1 });
  });

  it('allows the release time to double before it fails, because the wait for runners varies', () => {
    const slow = { vulnerabilities: 0, scorecardScore: 7, releaseMinutes: 10.5 };
    expect(compareRepository(recorded, { ...slow, releaseMinutes: 10 }).every(({ pass }) => pass)).toBe(true);
    expect(compareRepository(recorded, slow)[2]?.pass).toBe(false);
  });

  it('fails a metric that is not recorded yet', () => {
    const rows = compareRepository({ notMeasured }, { vulnerabilities: 0, scorecardScore: 7, releaseMinutes: 5 });
    expect(rows.every(({ pass }) => !pass)).toBe(true);
  });
});

describe('improveRepository', () => {
  it('keeps the better of each value and the reasons for what is not measured', () => {
    const next = improveRepository(recorded, { vulnerabilities: 1, scorecardScore: 8, releaseMinutes: 4 });
    expect(next).toEqual({ vulnerabilities: 0, scorecardScore: 8, releaseMinutes: 4, notMeasured });
  });

  it('records a metric that was not recorded as measured', () => {
    const next = improveRepository({}, { vulnerabilities: 3, scorecardScore: 6, releaseMinutes: 9 });
    expect(next).toEqual({ vulnerabilities: 3, scorecardScore: 6, releaseMinutes: 9, notMeasured: {} });
  });
});
