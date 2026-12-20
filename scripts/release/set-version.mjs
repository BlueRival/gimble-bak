// Makes a pull request branch hold the version that follows the version of its target branch,
// as a commit of its own. It commits and never pushes, so the caller decides when the result
// is published.
//
//   node set-version.mjs <scope>           set the version (needs BOT_NAME and BOT_EMAIL)
//   node set-version.mjs --check <scope>   only fail when the branch holds another version
//
// BASE_REF names the target branch as this clone knows it. Run inside the repository.
//
// All published packages (the workspace packages that are not private) hold one version. It is
// written into each of their package.json files and into package-lock.json, by npm. The
// repository root and the private packages are never versioned.

import { execFileSync } from 'node:child_process';
import { baseRefOf, botOf, git, gitSucceeds, identity } from './git.mjs';
import { diskSource, gitSource, publishedPackages, publishedVersion } from './packages.mjs';
import { runCommand } from './cli.mjs';
import { highestVersion, nextVersion, parseScope } from './rules.mjs';

const USAGE = 'usage: set-version.mjs [--check] <revision|minor|major>';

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

// The files npm changes: the package.json of each published package, and the lock file.
const filesOf = (packages) => [...packages.map((item) => `${item.folder}/package.json`), 'package-lock.json'];

// Writes the version into the published packages and the lock file. npm owns their format, so
// npm writes them. --package-lock-only keeps npm from installing anything.
function writeVersion(repo, packages, version) {
  const names = packages.flatMap((item) => ['--workspace', item.name]);
  const options = ['--no-git-tag-version', '--allow-same-version', '--ignore-scripts', '--package-lock-only'];
  execFileSync('npm', ['version', version, ...names, ...options], { cwd: repo, stdio: 'ignore' });
}

/**
 * Sets the version in the published packages and the lock file, and commits those files as
 * `bot`. Returns the version and whether it took a commit.
 */
export function setVersion({ repo, baseRef, scope, bot }) {
  const version = wantedVersion(repo, baseRef, scope);
  const packages = publishedPackages(diskSource(repo));
  const files = filesOf(packages);
  writeVersion(repo, packages, version);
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

// Fails when a published package holds another version than the one the branch must hold.
function checkVersion(repo, baseRef, scope) {
  const wanted = wantedVersion(repo, baseRef, scope);
  const wrong = publishedPackages(diskSource(repo)).filter((item) => item.version !== wanted);
  if (wrong.length > 0) {
    const have = wrong.map((item) => `${item.name} ${item.version}`).join(', ');
    throw new Error(
      `The published packages and package-lock.json must hold version ${wanted} ` +
        `(change_scope is ${scope}); the branch holds ${have}. ` +
        `Run: node scripts/release/set-version.mjs ${scope}`,
    );
  }
  return `version: ${wanted}`;
}

// The scope the command line names.
function scopeOf(text) {
  if (text === undefined) {
    throw new Error(USAGE);
  }
  return parseScope(text);
}

/** Does what the command line asks, in the repository at `repo`. Returns the line to print. */
export function main(args, environment, repo) {
  const [first, second] = args;
  const baseRef = baseRefOf(environment);
  if (first === '--check') {
    return checkVersion(repo, baseRef, scopeOf(second));
  }
  const scope = scopeOf(first);
  const bot = botOf(environment);
  const result = setVersion({ repo, baseRef, scope, bot });
  return `version: ${result.version} (${result.committed ? 'committed' : 'unchanged'})`;
}

runCommand(import.meta.url, () => main(process.argv.slice(2), process.env, process.cwd()), 'set-version: ');
