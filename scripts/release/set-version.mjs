// Makes the checked out pull request branch ready to merge: it puts the branch on top of its
// target branch as it is now, without the version commits it held, and adds one commit last
// that sets the version that follows the version of the target and writes that version's
// entries into the change logs. The release queue runs it right before the merge, one pull
// request at a time. It commits and never pushes, so the caller decides when the result is
// published. It resets the working tree, so run it in a clean clone.
//
//   node set-version.mjs <scope>             set the version (needs BOT_NAME and BOT_EMAIL)
//   node set-version.mjs --preview <scope>   only print the version a merge now would get
//
// BASE_REF names the target branch as this clone knows it. BODY is the description of the pull
// request: its change log section lists the entries (see description.mjs), and
// DEPENDENCY_UPDATE=true is for a dependency bot, which cannot write one. Both are text that
// anyone can write, so they travel in the environment and never in a command line. Run inside
// the repository.
//
// All published packages (the workspace packages that are not private) hold one version. It is
// written into each of their package.json files and into package-lock.json, by npm. A workspace
// package that depends on a published package, private or not, gets the range ^<version>. The
// repository root and the private packages are never versioned.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkDescription } from '../description.mjs';
import { baseRefOf, botOf, git, gitSucceeds, identity } from './git.mjs';
import { diskSource, gitSource, publishedPackages, publishedVersion, workspaceDependents } from './packages.mjs';
import { runCommand } from './cli.mjs';
import { rebuildBranch } from './rebuild-branch.mjs';
import { highestVersion, manifestWithVersion, nextVersion, parseScope, withRelease } from './rules.mjs';
import { scratchFor } from './scratch.mjs';

const USAGE = 'usage: set-version.mjs [--preview] <revision|minor|major>';

// The version a pull request is raised from: the higher of the version of the published
// packages on the target branch and the highest release tag vX.Y.Z that branch holds. Both
// are read because either can be behind: a version that was never released must not be
// lowered by an older tag, and a tag must not be reused when the package files were left
// behind.
function baseVersion(repo, baseRef) {
  const tags = git(repo, ['tag', '--list', 'v*', '--merged', baseRef]).split('\n');
  return highestVersion([publishedVersion(gitSource(repo, baseRef)), ...tags.map((tag) => tag.slice(1))]);
}

/** The version the branch must hold: the one that follows the version of its target. */
export function wantedVersion(repo, baseRef, scope) {
  return nextVersion(baseVersion(repo, baseRef), scope);
}

// The two files that list the releases, newest first, and what each starts with. They hold the
// same entries: CHANGELOG.md for a reader of the repository, and the release history of the
// project's page on the website. Only this script writes them.
const CHANGE_LOGS = [
  { file: 'CHANGELOG.md', start: '# Change log\n' },
  { file: 'site/pages/overview/history.md', start: '' },
];

// Generous: longer than a description is.
const MAX_BODY_LENGTH = 100_000;

// The files a new version changes: the package.json of each published package and of each
// workspace package that depends on one, the lock file, and the two change logs.
const filesOf = (packages, dependents) =>
  [...new Set([...packages, ...dependents].map((item) => `${item.folder}/package.json`))].toSorted().concat(
    'package-lock.json',
    CHANGE_LOGS.map((each) => each.file),
  );

// Writes the release into both change logs, as their newest release. A change log the branch
// does not have yet is started.
function writeChangeLogs(repo, release) {
  for (const { file, start } of CHANGE_LOGS) {
    const path = join(repo, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, withRelease(readOr(path, start), release));
  }
}

// The text of the file at `path`, or `missing` when there is no such file. One read, with no
// check before it, so the file cannot change between the check and the read.
function readOr(path, missing) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return missing;
    }
    throw error;
  }
}

// Writes the version into the published packages and moves every workspace dependency on them to
// that version, in the package.json files, then has npm bring the lock file in line: npm owns the
// format of the lock file. One npm process, because each costs most of a second to start.
// `npm version` is not used: it resolves a dependent against its old range, which a version below
// 0.1.0 never satisfies, and then reaches for the registry. --package-lock-only and --offline keep
// npm from installing or downloading anything.
function writeVersion(repo, packages, dependents, version) {
  const published = new Set(packages.map((item) => item.folder));
  const folders = new Set([...published, ...dependents.map((item) => item.folder)]);
  for (const folder of folders) {
    const file = join(repo, folder, 'package.json');
    const dependencies = dependents.find((item) => item.folder === folder)?.dependencies ?? [];
    writeFileSync(
      file,
      manifestWithVersion(readFileSync(file, 'utf8'), version, { own: published.has(folder), dependencies }),
    );
  }
  const npm = ['install', '--package-lock-only', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'];
  execFileSync('npm', npm, { cwd: repo, stdio: 'ignore' });
}

/**
 * Sets the version in the published packages and the lock file, writes the release (`entries`,
 * on the day `today`, yyyy-mm-dd) into both change logs, and commits those files as `bot`.
 * Returns the version and whether it took a commit. `write` puts the version into the package
 * files and the lock file; it is npm unless a test passes a mock.
 */
export function setVersion({ repo, baseRef, scope, bot, entries, today, write = writeVersion }) {
  const version = wantedVersion(repo, baseRef, scope);
  const source = diskSource(repo);
  const packages = publishedPackages(source);
  const dependents = workspaceDependents(source, packages);
  const files = filesOf(packages, dependents);
  write(repo, packages, dependents, version);
  writeChangeLogs(repo, { version, date: today, entries });
  git(repo, ['add', ...files]);
  if (gitSucceeds(repo, ['diff', '--cached', '--quiet', '--', ...files])) {
    return { version, committed: false };
  }
  // Two -m options make the trailer its own paragraph, which is where git looks for one. The
  // trailer is how the rebuild of a branch finds this commit and leaves it out.
  git(
    repo,
    ['-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify']
      .concat(['-m', `Set version to ${version}`, '-m', 'Version-Commit: true'])
      .concat(['--', ...files]),
    identity(bot),
  );
  return { version, committed: true };
}

// Whether the commit holds the same files as HEAD, and sits on top of the target branch.
const sameAs = (repo, commit, baseRef) =>
  gitSucceeds(repo, ['diff', '--quiet', commit, 'HEAD']) &&
  gitSucceeds(repo, ['merge-base', '--is-ancestor', baseRef, commit]);

// Puts the checked out branch on its target without its version commits, then sets the
// version. A branch that held the same result already is left as it was, so a run that
// changes nothing pushes nothing.
function rebuildAndSet(change, scratch) {
  const { repo, baseRef, bot } = change;
  const branch = git(repo, ['symbolic-ref', '--short', 'HEAD']);
  const old = git(repo, ['rev-parse', 'HEAD']);
  const rebuilt = rebuildBranch({ repo, branch, onto: baseRef, bot, scratch });
  if (rebuilt.status === 'needs hands') {
    return `needs hands: ${rebuilt.reason}`;
  }
  git(repo, ['reset', '-q', '--hard', branch]);
  const { version } = setVersion(change);
  if (sameAs(repo, old, baseRef)) {
    git(repo, ['reset', '-q', '--hard', old]);
    return `version: ${version} (unchanged)`;
  }
  return `version: ${version} (committed)`;
}

// The change log entries of the pull request. Throws when its description breaks a rule. A
// pull request without a description has an empty BODY.
function entriesOf(environment) {
  // Only these two variables, read by name: the rest of the environment may hold secrets.
  const body = environment['BODY'] ?? '';
  if (typeof body !== 'string' || body.length > MAX_BODY_LENGTH) {
    throw new Error(`BODY is not valid: it is longer than ${String(MAX_BODY_LENGTH)} characters`);
  }
  return checkDescription(body, { dependencyUpdate: environment['DEPENDENCY_UPDATE'] === 'true' }).changeLog;
}

// The scope the command line names.
function scopeOf(text) {
  if (text === undefined) {
    throw new Error(USAGE);
  }
  return parseScope(text);
}

/**
 * Does what the command line asks, in the repository `repo`. `now` is the moment of the call;
 * its day in UTC is the day of the release. `write` is passed on to setVersion. Returns the line to print.
 */
export function main(args, environment, { repo, now, write = writeVersion }) {
  const [first, second] = args;
  const baseRef = baseRefOf(environment);
  if (first === '--preview') {
    const scope = scopeOf(second);
    entriesOf(environment);
    return `version: ${wantedVersion(repo, baseRef, scope)}`;
  }
  const scope = scopeOf(first);
  const bot = botOf(environment);
  const entries = entriesOf(environment);
  const today = now.toISOString().slice(0, 10);
  return rebuildAndSet({ repo, baseRef, scope, bot, entries, today, write }, scratchFor(environment));
}

runCommand(
  import.meta.url,
  () => main(process.argv.slice(2), process.env, { repo: process.cwd(), now: new Date() }),
  'set-version: ',
);
