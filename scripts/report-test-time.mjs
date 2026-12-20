// Writes how long this CI run took into the run's summary, with a warning or a notice against the
// limit in .github/test-time.json. JOBS is the JSON list of the run's jobs as the GitHub API returned
// them. See test-time.mjs.
import { appendFileSync, readFileSync } from 'node:fs';
import { LIMIT_FILE, minutes, parseJobs, parseLimit, ratchetReport, testTime } from './test-time.mjs';

try {
  const time = testTime(parseJobs(JSON.parse(process.env.JOBS ?? 'null')));
  const report = ratchetReport(time, parseLimit(JSON.parse(readFileSync(LIMIT_FILE, 'utf8'))));
  console.log(`::${report.level}::${report.text}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== undefined) {
    appendFileSync(summary, [
      '### Test time',
      '',
      report.text,
      '',
      `- From the first job created to the last job completed: ${minutes(time.wallSeconds)} minutes`,
      `- Time on runners, every job added up: ${minutes(time.runnerSeconds)} minutes`,
      `- Longest job: ${time.longest.name}, ${minutes(time.longest.seconds)} minutes`,
      '',
    ].join('\n'));
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
