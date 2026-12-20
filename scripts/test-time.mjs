// The test time ratchet (checklist F3). CI measures how long its own run took, from the first job
// created to the last job completed, and compares that with the limit in .github/test-time.json.
// The limit only comes down: when the median of the last 5 successful runs on main is a whole minute
// under it, the report says how far. One fast run never lowers it. Over the limit is a warning and never a failure: how long a run waits for runners depends on
// GitHub and on the other runs of the account, not on the code.
// The jobs come from GitHub's "List jobs for a workflow run attempt":
// https://docs.github.com/en/rest/actions/workflow-jobs (completed_at is null for a job still running).

const SECONDS_PER_MINUTE = 60;
const MAX_LIMIT_MINUTES = 600;

/** How many runs on main the median that lowers the limit needs. */
export const RECENT_RUNS = 5;

/** The file that holds the limit, named in every report. */
export const LIMIT_FILE = '.github/test-time.json';

const isTime = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));

/** The completed jobs, with their times, from the jobs the GitHub API returned. */
export function parseJobs(apiJobs) {
  if (!Array.isArray(apiJobs)) {
    throw new Error('The GitHub API did not return a list of jobs.');
  }
  return apiJobs
    .filter((apiJob) => apiJob.completed_at !== null)
    .map((apiJob) => {
      const name = String(apiJob.name);
      for (const field of ['created_at', 'started_at', 'completed_at']) {
        if (!isTime(apiJob[field])) {
          throw new Error(`The job "${name}" has no valid ${field}.`);
        }
      }
      return { name, createdAt: apiJob.created_at, startedAt: apiJob.started_at, completedAt: apiJob.completed_at };
    });
}

/** The limit in minutes, from the contents of the limit file. */
export function parseLimit(file) {
  const limit = file?.limitMinutes;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT_MINUTES) {
    throw new Error(`${LIMIT_FILE} needs limitMinutes, a whole number from 1 to ${String(MAX_LIMIT_MINUTES)}.`);
  }
  return limit;
}

const seconds = (from, to) => (Date.parse(to) - Date.parse(from)) / 1000;

/** How long the run took, from its completed jobs. */
export function testTime(jobs) {
  if (jobs.length === 0) {
    return { wallSeconds: 0, runnerSeconds: 0, longest: { name: 'none', seconds: 0 } };
  }
  const first = Math.min(...jobs.map((job) => Date.parse(job.createdAt)));
  const last = Math.max(...jobs.map((job) => Date.parse(job.completedAt)));
  const ran = jobs.map((job) => ({ name: job.name, seconds: seconds(job.startedAt, job.completedAt) }));
  return {
    wallSeconds: (last - first) / 1000,
    runnerSeconds: ran.reduce((sum, job) => sum + job.seconds, 0),
    longest: ran.reduce((a, b) => (b.seconds > a.seconds ? b : a)),
  };
}

/** The wall seconds of each recent run, from the jobs the GitHub API returned for each. */
export function parseRecent(apiRuns) {
  if (!Array.isArray(apiRuns)) {
    throw new Error('The GitHub API did not return a list of runs.');
  }
  return apiRuns.map((apiJobs) => testTime(parseJobs(apiJobs)).wallSeconds);
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export const minutes = (value) => (value / SECONDS_PER_MINUTE).toFixed(1);

/** What the run says about its time against the limit, in minutes, with the wall seconds of the recent runs on main. */
export function ratchetReport(time, limitMinutes, recentWallSeconds) {
  const took = `The tests took ${minutes(time.wallSeconds)} minutes`;
  if (time.wallSeconds > limitMinutes * SECONDS_PER_MINUTE) {
    return { level: 'warning', text: `${took}, over the limit of ${String(limitMinutes)} minutes in ${LIMIT_FILE}.` };
  }
  if (recentWallSeconds.length >= RECENT_RUNS) {
    const typical = median(recentWallSeconds.slice(0, RECENT_RUNS));
    const lower = Math.ceil(typical / SECONDS_PER_MINUTE);
    if (lower < limitMinutes) {
      return {
        level: 'notice',
        text: `${took}. The median of the last ${String(RECENT_RUNS)} runs on main is ${minutes(typical)} minutes, so the limit in ${LIMIT_FILE} can come down from ${String(limitMinutes)} to ${String(lower)} minutes.`,
      };
    }
  }
  return { level: 'notice', text: `${took}, within the limit of ${String(limitMinutes)} minutes in ${LIMIT_FILE}.` };
}
