import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'vitest';
import { main as releaseOrder } from './release-order.mjs';
import { main as publishTag } from './publish-tag.mjs';
import { makeRepo, removeRepo } from './test-repo.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

// Runs a script as a command. It gets only the variables named here and the search path.
function run(script, cwd, environment) {
  const ran = spawnSync(process.execPath, [`${HERE}${script}`], {
    cwd,
    env: { PATH: process.env['PATH'], ...environment },
    encoding: 'utf8',
  });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

describe('publish-tag', () => {
  let repo = '';

  beforeEach(() => {
    repo = makeRepo({ 'sample-core': '0.0.3', 'sample-extra': '0.0.3' });
  });

  afterEach(() => {
    removeRepo(repo);
  });

  it('is latest above the latest on npm and previous below it', () => {
    assert.equal(publishTag({ VERSION: '4.1.13', LATEST: '4.1.12' }, repo), 'latest');
    assert.equal(publishTag({ VERSION: '4.1.12', LATEST: '4.1.13' }, repo), 'previous');
  });

  it('reads the version of the published packages when VERSION is not set', () => {
    assert.equal(publishTag({ LATEST: '0.0.2' }, repo), 'latest');
    assert.equal(publishTag({ LATEST: '0.1.0' }, repo), 'previous');
  });

  it('fails without LATEST, and with a VERSION that is set and empty', () => {
    assert.throws(() => publishTag({ VERSION: '4.1.12' }, repo), /LATEST is not valid/u);
    assert.throws(() => publishTag({ VERSION: '', LATEST: '1.0.0' }, repo), /VERSION is not valid/u);
  });

  it('runs as a command: prints the tag, and on a failure prints why and exits with 1', () => {
    assert.deepEqual(run('publish-tag.mjs', repo, { VERSION: '4.1.13', LATEST: '4.1.12' }), {
      status: 0,
      stdout: 'latest\n',
      stderr: '',
    });
    const failed = run('publish-tag.mjs', repo, { VERSION: '4.1.12' });
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
    assert.match(failed.stderr, /^LATEST is not valid/u);
  });
});

describe('release-order', () => {
  let repo = '';

  beforeEach(() => {
    repo = makeRepo({ 'sample-core': '4.1.13' });
  });

  afterEach(() => {
    removeRepo(repo);
  });

  const tags = 'v4.1.11\nv4.1.12\nv4.1.13\n';

  it('passes when the version below is on npm', () => {
    assert.equal(releaseOrder({ VERSION: '4.1.13', TAGS: tags, PUBLISHED: '["4.1.11","4.1.12"]' }, repo), '');
  });

  it('fails, and names the release to publish first, when it is not', () => {
    assert.throws(() => releaseOrder({ VERSION: '4.1.13', TAGS: tags, PUBLISHED: '["4.1.11"]' }, repo), {
      message:
        '4.1.12 is not on npm yet. Releases are published in order: run the release of ' +
        'v4.1.12 first, then run this one again.',
    });
  });

  it('reads the version of the published packages when VERSION is not set', () => {
    assert.throws(() => releaseOrder({ TAGS: tags, PUBLISHED: '["4.1.11"]' }, repo), /4\.1\.12 is not on npm yet/u);
  });

  it('fails when PUBLISHED is not JSON, or not a list of versions', () => {
    assert.throws(() => releaseOrder({ VERSION: '4.1.13', TAGS: 'v4.1.12', PUBLISHED: 'npm error' }, repo), /JSON/u);
    assert.throws(() => releaseOrder({ VERSION: '4.1.13', TAGS: 'v4.1.12', PUBLISHED: '"4.1.12"' }, repo), {
      message: 'PUBLISHED is not a list of versions: expected a JSON list of texts',
    });
  });

  it('runs as a command: prints nothing and exits with 0 when the order holds', () => {
    assert.deepEqual(run('release-order.mjs', repo, { VERSION: '4.1.13', TAGS: tags, PUBLISHED: '["4.1.12"]' }), {
      status: 0,
      stdout: '',
      stderr: '',
    });
  });
});

describe('admission', () => {
  const approvals = JSON.stringify([{ login: 'ann', role: 'admin', commit: 'c2' }]);

  it('runs as a command: prints the admin, and on bad input prints why and exits with 1', () => {
    assert.deepEqual(run('admission.mjs', HERE, { HEAD: 'c2', BOT_NAME: 'bot', APPROVALS: approvals }), {
      status: 0,
      stdout: 'ann\n',
      stderr: '',
    });
    assert.equal(run('admission.mjs', HERE, { HEAD: 'c1', BOT_NAME: 'bot', APPROVALS: approvals }).stdout, '');
    const failed = run('admission.mjs', HERE, { HEAD: 'c2', BOT_NAME: 'bot', APPROVALS: 'nope' });
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
  });
});

describe('checks', () => {
  const failedBefore = JSON.stringify([
    {
      name: 'test',
      bucket: 'fail',
      startedAt: '2026-12-21T17:50:00Z',
      link: 'https://github.com/a/b/actions/runs/7/job/1',
    },
  ]);

  it('runs as a command: prints the verdict, and on bad input prints why and exits with 1', () => {
    assert.deepEqual(run('checks.mjs', HERE, { CHECKS: failedBefore, SINCE: '2026-12-21T18:00:00Z', RERUN: 'false' }), {
      status: 0,
      stdout: 'rerun: 7\n',
      stderr: '',
    });
    const failed = run('checks.mjs', HERE, { CHECKS: failedBefore, SINCE: 'now', RERUN: 'false' });
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
  });
});
