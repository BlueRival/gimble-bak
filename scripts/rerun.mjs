// When a failed workflow run is run again by itself: only when every job that failed is one
// GitHub cancelled because no runner took it. That says nothing about the code, so the same
// jobs run again. Any other failure waits for a person.

/** The start of GitHub's annotation on a job it cancelled because no runner took it. */
export const RUNNER_LOST = 'The job was not acquired by Runner';

/** Attempts a run gets in all, the first one included. */
export const MAX_ATTEMPTS = 3;

/**
 * Whether to run the failed jobs of a run again after attempt `attempt`. `failed` lists the
 * jobs that failed or were cancelled, each as { name, annotations }.
 */
export const rerunDecision = (failed, attempt) => {
  const ownFailure = failed.find((job) => !job.annotations.some((message) => message.startsWith(RUNNER_LOST)));
  if (ownFailure !== undefined) {
    return { rerun: false, reason: `${ownFailure.name} failed on its own` };
  }
  if (failed.length === 0) {
    return { rerun: false, reason: 'no job failed because GitHub found no runner' };
  }
  if (attempt >= MAX_ATTEMPTS) {
    return { rerun: false, reason: `the run has had ${String(MAX_ATTEMPTS)} attempts` };
  }
  return { rerun: true, reason: `GitHub found no runner for: ${failed.map((job) => job.name).join(', ')}` };
};
