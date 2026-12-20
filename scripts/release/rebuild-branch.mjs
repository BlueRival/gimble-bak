// Rebuilds a branch on top of another commit without its version commits, in a throwaway
// working tree. The branch moves only at the very end, so every failure leaves it exactly
// where it was. Never pushes.

import { committer, git, gitSucceeds } from './git.mjs';
import { scratchFor } from './scratch.mjs';

// The commits of a range, oldest first, in one git call: each one's id, whether it is a merge, and
// whether it is a version commit (its Version-Commit trailer is exactly "true").
function commitsOf(repo, range) {
  const format = '%H%x1f%P%x1f%(trailers:key=Version-Commit,valueonly,separator=%x2c)%x1e';
  return git(repo, ['log', '--reverse', `--format=${format}`, range])
    .split('\x1e')
    .map((record) => record.trim())
    .filter((record) => record !== '')
    .map((record) => {
      const [id = '', parents = '', trailer = ''] = record.split('\x1f');
      return { id, isMerge: parents.includes(' '), isVersion: trailer.trim() === 'true' };
    });
}

// Applies each commit in the working tree, keeping its author, date and message. Returns the
// number of commits made, or the subject of the commit that did not apply.
function pick(tree, commits, environment) {
  let made = 0;
  for (const commit of commits) {
    if (!gitSucceeds(tree, ['cherry-pick', '-n', commit])) {
      return { conflict: git(tree, ['log', '-1', '--format=%s', commit]) };
    }
    // A change the new base already has leaves nothing staged.
    if (!gitSucceeds(tree, ['diff', '--cached', '--quiet'])) {
      git(tree, ['-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-C', commit], environment);
      made += 1;
    }
  }
  return { made };
}

// Applies the commits in a throwaway working tree on the base, then moves the branch there.
function rebuildInTree({ repo, branch, bot, old, base, picks, scratch }) {
  const tree = scratch.make();
  try {
    git(repo, ['worktree', 'add', '-q', '--detach', tree, base]);
    const result = pick(tree, picks, committer(bot));
    if ('conflict' in result) {
      return { status: 'needs hands', reason: `conflict in "${result.conflict}"` };
    }
    // The old value is passed so a branch that moved meanwhile is not overwritten.
    git(repo, ['update-ref', `refs/heads/${branch}`, git(tree, ['rev-parse', 'HEAD']), old]);
    return { status: 'rebuilt', commits: result.made };
  } finally {
    // When git removed the working tree, it has nothing left to prune.
    const removed = gitSucceeds(repo, ['worktree', 'remove', '--force', tree]);
    scratch.remove(tree);
    if (!removed) {
      git(repo, ['worktree', 'prune']);
    }
  }
}

/**
 * Rebuilds `branch` of the repository `repo` on `onto`, without its version commits, with
 * `bot` as committer. `scratch` makes the throwaway folder; it defaults to the folder the
 * process environment names. Returns `{ status: 'rebuilt', commits }`,
 * `{ status: 'up to date' }`, or `{ status: 'needs hands', reason }` when a person has to do it.
 */
export function rebuildBranch({ repo, branch, onto, bot, scratch = scratchFor(process.env) }) {
  const old = git(repo, ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`]);
  const base = git(repo, ['rev-parse', '--verify', `${onto}^{commit}`]);
  const range = `${base}..${old}`;
  const commits = commitsOf(repo, range);
  const picks = commits.filter((commit) => !commit.isVersion).map((commit) => commit.id);
  if (picks.length === commits.length && git(repo, ['merge-base', base, old]) === base) {
    return { status: 'up to date' };
  }
  if (commits.some((commit) => commit.isMerge)) {
    return { status: 'needs hands', reason: 'the branch has merge commits' };
  }
  return rebuildInTree({ repo, branch, bot, old, base, picks, scratch });
}
