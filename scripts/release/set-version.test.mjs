import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'vitest';
import { git } from './git.mjs';
import { main, setVersion, wantedVersion } from './set-version.mjs';
import { BOT, commitAll, makeRepo, removeRepo, write } from './test-repo.mjs';

const json = (repo, file) => JSON.parse(readFileSync(join(repo, file), 'utf8'));

// The versions of the files that carry one, as they are on disk.
function versionsIn(repo) {
  const lock = json(repo, 'package-lock.json').packages;
  return {
    core: json(repo, 'packages/core/package.json').version,
    extra: json(repo, 'packages/extra/package.json').version,
    kit: json(repo, 'packages/kit/package.json').version,
    lockCore: lock['packages/core'].version,
    lockExtra: lock['packages/extra'].version,
    lockKit: lock['packages/kit'].version,
  };
}

const env = { BASE_REF: 'main', BOT_NAME: BOT.name, BOT_EMAIL: BOT.email };
const BODY = 'change_scope: minor\n\n## Change log\n\n- Added a.\n- Fixed b.\n';
const ENTRIES = ['Added a.', 'Fixed b.'];
const TODAY = '2026-03-04';
const NOW = new Date('2026-03-04T23:59:59Z');

// A branch off main that has one change of its own.
function branch(repo) {
  git(repo, ['checkout', '-q', '-b', 'change']);
  write(repo, 'a.txt', 'a\n');
  commitAll(repo, 'Add a');
}

describe('setVersion', () => {
  let repo = '';

  beforeEach(() => {
    repo = makeRepo({ 'sample-core': '1.2.3', 'sample-extra': '1.2.3' });
    branch(repo);
  });

  afterEach(() => {
    removeRepo(repo);
  });

  it('commits the next version, as the bot, in every published package and the lock file only', () => {
    const result = setVersion({ repo, baseRef: 'main', scope: 'minor', bot: BOT, entries: ENTRIES, today: TODAY });

    assert.deepEqual(result, { version: '1.3.0', committed: true });
    assert.deepEqual(versionsIn(repo), {
      core: '1.3.0',
      extra: '1.3.0',
      kit: '0.0.1',
      lockCore: '1.3.0',
      lockExtra: '1.3.0',
      lockKit: '0.0.1',
    });
    assert.equal(
      git(repo, ['log', '-1', '--format=%an <%ae>|%s|%(trailers:key=Version-Commit)']),
      'release[bot] <release[bot]@example.com>|Set version to 1.3.0|Version-Commit: true',
    );
    assert.equal(
      git(repo, ['show', '--name-only', '--format=', 'HEAD']),
      'CHANGELOG.md\npackage-lock.json\npackages/core/package.json\npackages/extra/package.json\nsite/pages/overview/history.md',
    );
    const release = '## 1.3.0 - 2026-03-04\n\n- Added a.\n- Fixed b.\n';
    assert.equal(readFileSync(join(repo, 'CHANGELOG.md'), 'utf8'), `# Change log\n\n${release}`);
    assert.equal(readFileSync(join(repo, 'site/pages/overview/history.md'), 'utf8'), release);
    assert.equal(git(repo, ['status', '--porcelain']), '');
  });

  it('moves a workspace dependency on a published package to the new version, private packages too', () => {
    const zero = makeRepo({ 'sample-core': '0.0.2' });
    const kit = json(zero, 'packages/kit/package.json');
    write(
      zero,
      'packages/kit/package.json',
      `${JSON.stringify({ ...kit, dependencies: { 'sample-core': '^0.0.2' } }, null, 2)}\n`,
    );
    const lock = json(zero, 'package-lock.json');
    const lockKit = { ...lock.packages['packages/kit'], dependencies: { 'sample-core': '^0.0.2' } };
    write(
      zero,
      'package-lock.json',
      `${JSON.stringify({ ...lock, packages: { ...lock.packages, 'packages/kit': lockKit } }, null, 2)}\n`,
    );
    commitAll(zero, 'Kit uses core');
    branch(zero);

    assert.deepEqual(
      setVersion({ repo: zero, baseRef: 'main', scope: 'revision', bot: BOT, entries: ENTRIES, today: TODAY }),
      { version: '0.0.3', committed: true },
    );
    assert.deepEqual(json(zero, 'packages/kit/package.json').dependencies, { 'sample-core': '^0.0.3' });
    assert.equal(json(zero, 'packages/kit/package.json').version, '0.0.1');
    assert.deepEqual(json(zero, 'package-lock.json').packages['packages/kit'].dependencies, {
      'sample-core': '^0.0.3',
    });
    assert.equal(
      git(zero, ['show', '--name-only', '--format=', 'HEAD']),
      'CHANGELOG.md\npackage-lock.json\npackages/core/package.json\npackages/kit/package.json\nsite/pages/overview/history.md',
    );
    assert.equal(git(zero, ['status', '--porcelain']), '');
    removeRepo(zero);
  });
});

describe('wantedVersion', () => {
  let repo = '';

  beforeEach(() => {
    repo = makeRepo({ 'sample-core': '1.2.3', 'sample-extra': '1.2.3' });
  });

  afterEach(() => {
    removeRepo(repo);
  });

  it('counts from the version of the published packages on the target branch', () => {
    assert.equal(wantedVersion(repo, 'main', 'major'), '2.0.0');
  });

  it('counts from a release tag that is higher than the package version', () => {
    git(repo, ['tag', 'v1.4.0']);
    git(repo, ['tag', 'v9.0.0-rc.1']);

    assert.equal(wantedVersion(repo, 'main', 'revision'), '1.4.1');
  });

  it('leaves out a tag that the target branch does not hold', () => {
    git(repo, ['checkout', '-q', '-b', 'other']);
    write(repo, 'b.txt', 'b\n');
    commitAll(repo, 'Add b');
    git(repo, ['tag', 'v5.0.0']);

    assert.equal(wantedVersion(repo, 'main', 'revision'), '1.2.4');
  });

  it('refuses published packages that hold different versions, and names each', () => {
    write(repo, 'packages/extra/package.json', '{"name":"sample-extra","version":"1.2.4"}\n');
    commitAll(repo, 'Move extra');

    assert.throws(() => wantedVersion(repo, 'main', 'revision'), {
      message: 'The published packages must all hold the same version:\n  sample-core: 1.2.3\n  sample-extra: 1.2.4',
    });
  });

  it('ignores the version of a private package', () => {
    write(repo, 'packages/kit/package.json', '{"name":"sample-kit","version":"7.0.0","private":true}\n');
    commitAll(repo, 'Move kit');

    assert.equal(wantedVersion(repo, 'main', 'revision'), '1.2.4');
  });
});

// A mock of the npm writer: sets the version in each published package.json, so the command line
// tests run without npm. The setVersion tests above cover npm itself.
function writeWithoutNpm(repo, packages, dependents, version) {
  for (const item of packages) {
    const file = join(item.folder, 'package.json');
    writeFileSync(join(repo, file), JSON.stringify({ ...json(repo, file), version }, null, 2) + '\n');
  }
}

describe('set-version command line', () => {
  let repo = '';
  const run = (args, environment = { ...env, BODY }) =>
    main(args, environment, { repo, now: NOW, write: writeWithoutNpm });

  beforeEach(() => {
    repo = makeRepo({ 'sample-core': '1.2.3' });
    branch(repo);
  });

  afterEach(() => {
    removeRepo(repo);
  });

  it('sets the version in one commit on top of the branch, and a preview changes nothing', () => {
    assert.equal(run(['--preview', 'minor']), 'version: 1.3.0');
    assert.equal(git(repo, ['rev-parse', 'HEAD']), git(repo, ['rev-parse', 'change']));
    assert.equal(run(['minor']), 'version: 1.3.0 (committed)');
    assert.equal(git(repo, ['log', '--format=%s', 'main..change']), 'Set version to 1.3.0\nAdd a');
  });

  it('puts the branch on a moved target without its old version commit', () => {
    run(['minor']);
    git(repo, ['checkout', '-q', 'main']);
    write(repo, 'b.txt', 'b\n');
    commitAll(repo, 'Add b');
    git(repo, ['checkout', '-q', 'change']);

    assert.equal(run(['minor']), 'version: 1.3.0 (committed)');
    assert.equal(git(repo, ['log', '--format=%s', 'main..change']), 'Set version to 1.3.0\nAdd a');
    assert.equal(git(repo, ['merge-base', 'main', 'change']), git(repo, ['rev-parse', 'main']));
  });

  it('leaves a branch that already holds the result as it was', () => {
    run(['minor']);
    const head = git(repo, ['rev-parse', 'HEAD']);

    assert.equal(run(['minor']), 'version: 1.3.0 (unchanged)');
    assert.equal(git(repo, ['rev-parse', 'HEAD']), head);
    assert.equal(git(repo, ['status', '--porcelain']), '');
  });

  it('says it needs hands, and leaves the branch alone, when the branch conflicts with its target', () => {
    git(repo, ['checkout', '-q', 'main']);
    write(repo, 'a.txt', 'other\n');
    commitAll(repo, 'Change a on main');
    git(repo, ['checkout', '-q', 'change']);
    const head = git(repo, ['rev-parse', 'HEAD']);

    assert.equal(run(['minor']), 'needs hands: conflict in "Add a"');
    assert.equal(git(repo, ['rev-parse', 'HEAD']), head);
  });

  it('takes a dependency update with an empty change log, and commits its one Internal entry', () => {
    const update = { ...env, BODY: 'change_scope: minor\n\n## Change log\n\n', DEPENDENCY_UPDATE: 'true' };

    assert.equal(run(['revision'], update), 'version: 1.2.4 (committed)');
    const changeLog = git(repo, ['show', 'HEAD:CHANGELOG.md']);
    assert.match(changeLog, /1\.2\.4/);
    assert.match(changeLog, /^- Internal: dependency update\.$/m);
    assert.doesNotMatch(changeLog, /Added a|Fixed b/);
  });

  it('counts from origin/main when no target branch is named', () => {
    git(repo, ['update-ref', 'refs/remotes/origin/main', 'main']);

    assert.equal(run(['--preview', 'revision'], { BODY }), 'version: 1.2.4');
  });
});

// These fail before the repository is read, so none is made.
describe('set-version command line, refusing its input', () => {
  const call = { repo: '/nonexistent', now: NOW };
  const withBody = { ...env, BODY };

  it('refuses to set the version without the identity of the bot', () => {
    assert.throws(() => main(['minor'], { BASE_REF: 'main', BODY }, call), /BOT_NAME and BOT_EMAIL are required/);
  });

  it.each([
    ['without a scope', []],
    ['with --preview and no scope', ['--preview']],
  ])('refuses a command line %s, and says how it is used', (_what, args) => {
    assert.throws(() => main(args, withBody, call), {
      message: 'usage: set-version.mjs [--preview] <revision|minor|major>',
    });
  });

  it.each([[['patch']], [['--preview', 'patch']]])('refuses the unknown scope of %j', (args) => {
    assert.throws(() => main(args, withBody, call), { message: 'scope "patch" is not revision, minor or major' });
  });

  it('refuses a target branch that is set and empty', () => {
    assert.throws(() => main(['minor'], { ...withBody, BASE_REF: '' }, call), /BASE_REF is not valid/);
  });

  it('refuses a description with an empty change log, in both modes', () => {
    const empty = { ...env, BODY: 'change_scope: minor\n\n## Change log\n\n' };

    assert.throws(() => main(['--preview', 'minor'], empty, call), /Change log: empty/);
    assert.throws(() => main(['minor'], empty, call), /Change log: empty/);
    assert.throws(() => main(['minor'], { ...env, BODY: 'x'.repeat(100_001) }, call), /BODY is not valid/);
  });
});
