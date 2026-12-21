// What the release queue makes of the required checks of the commit it waits on. A check that
// failed before this turn of the queue began is a result of an earlier turn: when the queue
// pushed no new commit, because the branch already held the tip of main, GitHub still shows it.
// The queue runs its workflow run again, once, and waits for the new result. A failure from this
// turn ends the turn, and so does an old failure that is not a workflow run of this repository,
// because the queue cannot run it again.

const RUN_LINK = /\/actions\/runs\/(\d+)(?:\/|$)/u;

// The id of the workflow run a check belongs to, or undefined when it is not one.
const runOf = (check) => RUN_LINK.exec(check.link)?.[1];

/**
 * What the queue does next: { verdict: 'pass' }, { verdict: 'wait' }, { verdict: 'failed', names }
 * or { verdict: 'rerun', runs }. `checks` is the list `gh pr checks --json name,bucket,startedAt,link`
 * gives, `since` the time this turn began, and `rerun` whether this turn already ran the old
 * failures again.
 */
export function checksVerdict(checks, since, rerun) {
  const start = Date.parse(since);
  const failed = checks.filter((check) => check.bucket === 'fail');
  const old = failed.filter((check) => Date.parse(check.startedAt) < start);
  const stuck = failed.filter((check) => !old.includes(check) || runOf(check) === undefined);
  if (stuck.length > 0) {
    return { verdict: 'failed', names: stuck.map((check) => check.name) };
  }
  if (old.length > 0 && !rerun) {
    return { verdict: 'rerun', runs: [...new Set(old.map(runOf))] };
  }
  const waiting = checks.length === 0 || checks.some((check) => check.bucket !== 'pass' && check.bucket !== 'skipping');
  return { verdict: waiting ? 'wait' : 'pass' };
}
