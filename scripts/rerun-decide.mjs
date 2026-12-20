// Prints "rerun: <why>" or "stop: <why>" for a failed workflow run. JOBS is a JSON list of the
// jobs that failed or were cancelled, each { name, annotations }. ATTEMPT is the attempt that ended.
import { rerunDecision } from './rerun.mjs';

const isJob = (job) =>
  typeof job === 'object' &&
  job !== null &&
  typeof job.name === 'string' &&
  Array.isArray(job.annotations) &&
  job.annotations.every((message) => typeof message === 'string');

try {
  const jobs = JSON.parse(process.env['JOBS'] ?? '');
  const attempt = Number(process.env['ATTEMPT']);
  if (!Array.isArray(jobs) || !jobs.every(isJob) || !Number.isInteger(attempt) || attempt < 1) {
    throw new Error('JOBS must be a list of { name, annotations } and ATTEMPT a whole number from 1.');
  }
  const decision = rerunDecision(jobs, attempt);
  console.log(`${decision.rerun ? 'rerun' : 'stop'}: ${decision.reason}`);
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
