import { describe, expect, it } from 'vitest';
import { LIMIT_FILE, median, parseJobs, parseLimit, parseRecent, ratchetReport, testTime } from './test-time.mjs';

const job = (name, createdAt, startedAt, completedAt) => ({ name, createdAt, startedAt, completedAt });

describe('testTime', () => {
  it('counts from the first job created to the last job completed, and adds up the time each job ran', () => {
    const time = testTime([
      job('check', '2026-01-01T00:00:00Z', '2026-01-01T00:00:30Z', '2026-01-01T00:03:30Z'),
      job('test', '2026-01-01T00:00:10Z', '2026-01-01T00:01:10Z', '2026-01-01T00:06:10Z'),
    ]);
    expect(time).toEqual({ wallSeconds: 370, runnerSeconds: 480, longest: { name: 'test', seconds: 300 } });
  });

  it('measures nothing when no job has completed', () => {
    expect(testTime([])).toEqual({ wallSeconds: 0, runnerSeconds: 0, longest: { name: 'none', seconds: 0 } });
  });
});

describe('ratchetReport', () => {
  const took = (seconds) => ({ wallSeconds: seconds, runnerSeconds: seconds, longest: { name: 'x', seconds } });
  const fiveRuns = [250, 900, 240, 230, 260];

  it('warns when the tests took longer than the limit', () => {
    expect(ratchetReport(took(601), 10, fiveRuns)).toEqual({
      level: 'warning',
      text: `The tests took 10.0 minutes, over the limit of 10 minutes in ${LIMIT_FILE}.`,
    });
  });

  it('says how far the limit can come down when the median of the last 5 runs on main took a whole minute less', () => {
    expect(ratchetReport(took(560), 10, fiveRuns)).toEqual({
      level: 'notice',
      text: `The tests took 9.3 minutes. The median of the last 5 runs on main is 4.2 minutes, so the limit in ${LIMIT_FILE} can come down from 10 to 5 minutes.`,
    });
  });

  it('never lowers the limit from one fast run', () => {
    expect(ratchetReport(took(60), 10, [560, 570, 580, 590, 60]).text).toBe(
      `The tests took 1.0 minutes, within the limit of 10 minutes in ${LIMIT_FILE}.`,
    );
  });

  it('never lowers the limit from fewer than 5 runs on main', () => {
    expect(ratchetReport(took(60), 10, [60, 60, 60, 60]).text).toBe(
      `The tests took 1.0 minutes, within the limit of 10 minutes in ${LIMIT_FILE}.`,
    );
  });
});

describe('median', () => {
  it('takes the middle value of an odd count and the mean of the two middle values of an even count', () => {
    expect([median([3, 1, 2]), median([4, 1, 3, 2])]).toEqual([2, 2.5]);
  });
});

describe('parseRecent', () => {
  const apiJob = (completedAt) => ({
    name: 'test',
    created_at: '2026-01-01T00:00:00Z',
    started_at: '2026-01-01T00:00:00Z',
    completed_at: completedAt,
  });

  it('measures each recent run from its jobs', () => {
    expect(parseRecent([[apiJob('2026-01-01T00:02:00Z')], [apiJob('2026-01-01T00:03:00Z')]])).toEqual([120, 180]);
  });

  it('fails on anything that is not a list of runs', () => {
    expect(() => parseRecent({ runs: [] })).toThrow('The GitHub API did not return a list of runs.');
  });
});

describe('parseJobs', () => {
  it('keeps the completed jobs with their times, from what the GitHub API returned', () => {
    const jobs = parseJobs([
      {
        name: 'check',
        created_at: '2026-01-01T00:00:00Z',
        started_at: '2026-01-01T00:00:01Z',
        completed_at: '2026-01-01T00:00:02Z',
      },
      { name: 'time', created_at: '2026-01-01T00:00:00Z', started_at: '2026-01-01T00:00:01Z', completed_at: null },
    ]);
    expect(jobs).toEqual([job('check', '2026-01-01T00:00:00Z', '2026-01-01T00:00:01Z', '2026-01-01T00:00:02Z')]);
  });

  it('fails on a job without a valid time, so a wrong number is never reported', () => {
    expect(() =>
      parseJobs([{ name: 'check', created_at: 'yesterday', started_at: null, completed_at: '2026-01-01T00:00:02Z' }]),
    ).toThrow('The job "check" has no valid created_at.');
  });

  it('fails on anything that is not a list of jobs', () => {
    expect(() => parseJobs({ jobs: [] })).toThrow('The GitHub API did not return a list of jobs.');
  });
});

describe('parseLimit', () => {
  it('reads a whole number of minutes', () => {
    expect(parseLimit({ limitMinutes: 10 })).toBe(10);
  });

  it('fails on a limit that is not a whole number of minutes from 1 to 600', () => {
    expect(() => parseLimit({ limitMinutes: 0 })).toThrow(
      `${LIMIT_FILE} needs limitMinutes, a whole number from 1 to 600.`,
    );
  });
});
