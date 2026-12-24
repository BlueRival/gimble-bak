// The numbers of `npm run metrics:repository`, as pure functions of the reports that npm audit, OpenSSF Scorecard
// and GitHub return. They describe the repository, not one package, so they are recorded apart from the packages.

/**
 * How each repository metric is judged, the same way as the package metrics. The release time is the minutes from
 * the queue's merge to the published GitHub release; most of it is the wait for runners, so it fails only past double.
 */
export const repositoryMetrics = [
  { metric: 'vulnerabilities', better: 'lower' },
  { metric: 'scorecardScore', better: 'higher' },
  { metric: 'releaseMinutes', better: 'lower', slack: 2 },
];

function numberOf(value, what) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`The ${what} holds no number.`);
  return value;
}

function minutesBetween(start, end) {
  const ms = Date.parse(end) - Date.parse(start);
  return Math.round(numberOf(ms, 'release report: merge or publish time') / 6000) / 10;
}

/** Whether a status says that the service has no answer today, rather than that our request is wrong. */
export const outageOf = (status) => status === 404 || status >= 500;

/**
 * `audit` is `npm audit --json`, `release` the latest release's times, and `scorecard` the Scorecard API's project,
 * or `{ unavailable }` with the reason when that service did not answer. The score is then left out.
 */
export function measureRepository({ audit, scorecard, release }) {
  const down = scorecard?.unavailable !== undefined;
  return {
    vulnerabilities: numberOf(audit?.metadata?.vulnerabilities?.total, 'npm audit report'),
    ...(down ? {} : { scorecardScore: numberOf(scorecard?.score, 'Scorecard report') }),
    releaseMinutes: minutesBetween(release?.mergedAt, release?.publishedAt),
  };
}

function judge({ better, slack = 1 }, bar, actual) {
  if (actual === undefined) return true;
  if (bar === undefined) return false;
  return better === 'higher' ? actual >= bar : actual <= bar * slack;
}

/**
 * One row per metric, in the shape of the package rows. A metric with no recorded bar fails, and one that could not be
 * measured passes with no `actual`.
 */
export function compareRepository(recorded, measured) {
  return repositoryMetrics.map((rule) => {
    const bar = recorded[rule.metric];
    const actual = measured[rule.metric];
    return { name: 'repository', metric: rule.metric, bar, actual, pass: judge(rule, bar, actual) };
  });
}

/** The recorded values moved to every measured value that is better. `notMeasured` says why a metric has no number. */
export function improveRepository(recorded, measured) {
  const values = repositoryMetrics.map(({ metric, better }) => {
    const before = recorded[metric];
    const after = measured[metric];
    if (before === undefined) return [metric, after];
    if (after === undefined) return [metric, before];
    return [metric, better === 'higher' ? Math.max(before, after) : Math.min(before, after)];
  });
  return { ...Object.fromEntries(values), notMeasured: recorded.notMeasured ?? {} };
}
