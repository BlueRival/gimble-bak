import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'vitest';
import { git, gitBlobs } from './git.mjs';
import { commitAll, makeRepo, removeRepo, write } from './test-repo.mjs';

describe('gitBlobs', () => {
  let repo = '';

  afterEach(() => {
    removeRepo(repo);
  });

  it('returns the text of each blob in the order asked, multi-byte text and empty files included', () => {
    repo = makeRepo({ 'sample-core': '1.0.0' });
    write(repo, 'one.txt', 'caf\u00e9\n');
    write(repo, 'two.txt', '');
    commitAll(repo, 'Add files');
    const id = (file) => git(repo, ['rev-parse', `HEAD:${file}`]);

    assert.deepEqual(gitBlobs(repo, [id('two.txt'), id('one.txt'), id('two.txt')]), ['', 'caf\u00e9\n', '']);
    assert.deepEqual(gitBlobs(repo, []), []);
  });

  it('throws with git output when an id is not a file', () => {
    repo = makeRepo({ 'sample-core': '1.0.0' });

    assert.throws(() => gitBlobs(repo, [git(repo, ['rev-parse', 'HEAD'])]), /is not a file/);
    assert.throws(() => gitBlobs(repo, ['0000000000000000000000000000000000000000']), /is not a file|missing/);
  });
});

describe('test repositories', () => {
  let repo = '';

  afterEach(() => {
    removeRepo(repo);
  });

  // Git runs its upkeep after a commit in a process of its own. That process writes into .git while
  // a test copies or removes the folder, and the copy or the removal fails now and then.
  it('turn off the upkeep git runs after a commit', () => {
    repo = makeRepo({ 'sample-core': '1.0.0' });

    assert.equal(git(repo, ['config', '--local', 'maintenance.auto']), 'false');
  });
});
