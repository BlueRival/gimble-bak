// Git repositories for the tests of the release scripts: an npm workspace with published
// packages and a private one, in a scratch folder.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from './git.mjs';
import { scratchFor } from './scratch.mjs';

const scratch = scratchFor(process.env);

const AUTHOR = {
  GIT_AUTHOR_NAME: 'Author',
  GIT_AUTHOR_EMAIL: 'author@example.com',
  GIT_COMMITTER_NAME: 'Author',
  GIT_COMMITTER_EMAIL: 'author@example.com',
  GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
};

export const BOT = { name: 'release[bot]', email: 'release[bot]@example.com' };

export function write(repo, file, text) {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), text);
}

/** Commits everything in the working tree. Returns the id of the commit. */
export function commitAll(repo, message) {
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '--no-verify', '-m', message], AUTHOR);
  return git(repo, ['rev-parse', 'HEAD']);
}

/**
 * A new repository with one commit on main: an npm workspace with the published packages
 * `versions` names (package name to version) and one private package at 0.0.1.
 */
export function makeRepo(versions) {
  const repo = scratch.make();
  git(repo, ['init', '-q', '-b', 'main']);
  // Git's automatic upkeep after each commit only costs time in a repository this small.
  git(repo, ['config', 'maintenance.auto', 'false']);
  const packages = { ...versions, 'sample-kit': { version: '0.0.1', private: true } };
  const lock = { name: 'sample-root', lockfileVersion: 3, packages: { '': { name: 'sample-root', workspaces: ['packages/*'] } } };
  write(repo, 'package.json', `${JSON.stringify({ name: 'sample-root', private: true, workspaces: ['packages/*'] }, null, 2)}\n`);
  for (const [name, entry] of Object.entries(packages)) {
    const { version, private: isPrivate } = typeof entry === 'string' ? { version: entry } : entry;
    const folder = `packages/${name.replace('sample-', '')}`;
    const manifest = { name, version, ...(isPrivate ? { private: true } : {}) };
    write(repo, `${folder}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);
    lock.packages[`node_modules/${name}`] = { resolved: folder, link: true };
    lock.packages[folder] = { name, version };
  }
  write(repo, 'package-lock.json', `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'Start');
  return repo;
}

/** Removes a repository that makeRepo made. */
export function removeRepo(repo) {
  scratch.remove(repo);
}
