import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  highestVersion,
  manifestWithVersion,
  nextVersion,
  parseManifest,
  parseScope,
  publishTag,
  releaseSection,
  sharedVersion,
  unpublishedPredecessor,
  withRelease,
} from './rules.mjs';

describe('parseScope', () => {
  it.each([['revision'], ['minor'], ['major']])('reads %s', (scope) => {
    assert.equal(parseScope(scope), scope);
  });

  it('refuses an unknown scope', () => {
    assert.throws(() => parseScope('patch'), { message: 'scope "patch" is not revision, minor or major' });
  });
});

describe('nextVersion', () => {
  it('raises the part the scope names and resets the parts after it, from 0.1.0 on', () => {
    assert.equal(nextVersion('3.1.4', 'revision'), '3.1.5');
    assert.equal(nextVersion('3.1.4', 'minor'), '3.2.0');
    assert.equal(nextVersion('3.1.4', 'major'), '4.0.0');
    assert.equal(nextVersion('0.1.0', 'revision'), '0.1.1');
    assert.equal(nextVersion('0.1.0', 'minor'), '0.2.0');
    assert.equal(nextVersion('0.9.9', 'major'), '1.0.0');
  });

  it('raises the patch for every scope while the version is below 0.1.0', () => {
    for (const scope of ['revision', 'minor', 'major']) {
      assert.equal(nextVersion('0.0.2', scope), '0.0.3');
    }
    assert.equal(nextVersion('0.0.0', 'major'), '0.0.1');
    assert.equal(nextVersion('0.0.9', 'minor'), '0.0.10');
  });

  it('still refuses an unknown scope below 0.1.0', () => {
    assert.throws(() => nextVersion('0.0.2', 'patch'), { message: 'scope "patch" is not revision, minor or major' });
  });

  it.each([
    ['two parts', '3.1'],
    ['four parts', '3.1.4.1'],
    ['a suffix', '3.1.4-rc.1'],
    ['a part with a zero in front', '3.01.4'],
    ['a part that is not a number', '3.x.4'],
    ['a part too large to count with', '3.1.99999999999999999999'],
    ['no text', ''],
  ])('refuses a version with %s', (_what, version) => {
    assert.throws(() => nextVersion(version, 'minor'), { message: `version "${version}" is not X.Y.Z` });
  });
});

describe('highestVersion', () => {
  it('compares each part as a number', () => {
    assert.equal(highestVersion(['0.9.0', '0.10.0', '0.2.30']), '0.10.0');
    assert.equal(highestVersion(['1.2.9', '1.2.10', '1.2.3']), '1.2.10');
    assert.equal(highestVersion(['2.0.0', '10.0.0', '9.9.9']), '10.0.0');
  });

  it('skips anything that is not X.Y.Z and falls back to 0.0.0', () => {
    assert.equal(highestVersion(['3.1.4-rc.1', 'next', '3.1.3']), '3.1.3');
    assert.equal(highestVersion([]), '0.0.0');
  });
});

describe('parseManifest', () => {
  it('reads the name, the version and whether it is private, and lets the rest pass', () => {
    const text = JSON.stringify({ name: 'a', version: '1.2.3', dependencies: { one: '^1.0.0' } });
    assert.deepEqual(parseManifest(text), { name: 'a', version: '1.2.3', private: false });
    assert.equal(parseManifest('{"name":"a","version":"1.2.3","private":true}').private, true);
  });

  it('refuses a package.json without a version, or that is not an object', () => {
    assert.throws(() => parseManifest('{"name":"a"}'), /version is not a text/u);
    assert.throws(() => parseManifest('[]'), /not an object/u);
  });
});

describe('sharedVersion', () => {
  it('is the version that all packages hold', () => {
    assert.equal(
      sharedVersion([
        { name: 'a', version: '0.0.2' },
        { name: 'b', version: '0.0.2' },
      ]),
      '0.0.2',
    );
  });

  it('names each package and its version when they differ', () => {
    assert.throws(
      () =>
        sharedVersion([
          { name: 'a', version: '0.0.2' },
          { name: 'b', version: '0.0.3' },
        ]),
      {
        message: 'The published packages must all hold the same version:\n  a: 0.0.2\n  b: 0.0.3',
      },
    );
  });

  it('refuses a list without a package', () => {
    assert.throws(() => sharedVersion([]), /No published package found/u);
  });
});

describe('publishTag', () => {
  it('is latest above the latest on npm, and previous below it', () => {
    assert.equal(publishTag('4.1.13', '4.1.12'), 'latest');
    assert.equal(publishTag('5.0.0', '4.10.3'), 'latest');
    assert.equal(publishTag('4.9.0', '4.10.0'), 'previous');
    assert.equal(publishTag('0.0.3', '0.1.0'), 'previous');
  });

  it('throws for a version that is not X.Y.Z, or the same as the latest', () => {
    assert.throws(() => publishTag('4.1', '4.1.11'), /"4.1" is not X.Y.Z/u);
    assert.throws(() => publishTag('4.1.12', 'latest'), /"latest" is not X.Y.Z/u);
    assert.throws(() => publishTag('4.1.11', '4.1.11'), /4.1.11 is already on npm/u);
  });
});

describe('unpublishedPredecessor', () => {
  it('is undefined when the version below this one is on npm', () => {
    assert.equal(
      unpublishedPredecessor('4.1.13', ['4.1.11', '4.1.12', '4.1.13', '4.1.14'], ['4.1.11', '4.1.12']),
      undefined,
    );
  });

  it('is the version below this one when it has a tag but is not on npm yet', () => {
    assert.equal(unpublishedPredecessor('4.1.13', ['4.1.11', '4.1.12', '4.1.13'], ['4.1.11']), '4.1.12');
    assert.equal(unpublishedPredecessor('5.0.0', ['4.1.12', '4.10.0', '5.0.0'], ['4.1.12']), '4.10.0');
    assert.equal(unpublishedPredecessor('0.0.3', ['0.0.1', '0.0.2', '0.0.3'], ['0.0.1']), '0.0.2');
  });

  it('is undefined for the first version, and skips tags that are not X.Y.Z', () => {
    assert.equal(unpublishedPredecessor('1.0.0', ['1.0.0'], []), undefined);
    assert.equal(unpublishedPredecessor('4.1.13', ['4.1.12', '4.1.13-rc.1', '4.1.13'], ['4.1.12']), undefined);
  });
});

describe('releaseSection', () => {
  it('is the heading with version and day, a blank line, then one list item per entry', () => {
    assert.equal(
      releaseSection({ version: '1.3.0', date: '2026-01-02', entries: ['Added a.', 'Fixed b.'] }),
      '## 1.3.0 - 2026-01-02\n\n- Added a.\n- Fixed b.',
    );
  });
});

describe('withRelease', () => {
  const release = { version: '1.3.0', date: '2026-01-02', entries: ['Added a.'] };
  const old = '## 1.2.0 - 2025-12-01\n\n- Old.\n';

  it('makes a log of an empty text', () => {
    assert.equal(withRelease('', release), '## 1.3.0 - 2026-01-02\n\n- Added a.\n');
  });

  it('puts the release under the intro and above the older releases', () => {
    assert.equal(
      withRelease(`# Change log\n\n${old}`, release),
      `# Change log\n\n## 1.3.0 - 2026-01-02\n\n- Added a.\n\n${old}`,
    );
  });

  it('replaces the newest release when it has the same version, so a second write changes nothing', () => {
    const once = withRelease(`# Change log\n\n${old}`, release);
    assert.equal(withRelease(once, release), once);
    assert.equal(
      withRelease(once, { ...release, entries: ['Changed.'] }),
      `# Change log\n\n## 1.3.0 - 2026-01-02\n\n- Changed.\n\n${old}`,
    );
  });
});

describe('manifestWithVersion', () => {
  const text =
    '{\n    "name": "@sample/kit",\n    "version": "0.0.1",\n    "dependencies": {\n        "@sample/core": "^0.0.2",\n        "other": "1.0.0"\n    }\n}\n';

  it('sets the version and leaves every other field, its order and the indentation as they were', () => {
    const next = manifestWithVersion(text, '0.0.3', { own: true, dependencies: [] });
    assert.equal(next, text.replace('"0.0.1"', '"0.0.3"'));
  });

  it('moves each named dependency to the version, a scoped name included, and nothing else', () => {
    const next = manifestWithVersion(text, '0.0.3', { own: false, dependencies: ['dependencies.@sample/core'] });
    assert.deepEqual(JSON.parse(next), {
      ...JSON.parse(text),
      dependencies: { '@sample/core': '^0.0.3', other: '1.0.0' },
    });
    assert.equal(JSON.parse(next).version, '0.0.1');
  });

  it('keeps a file with tabs and no final newline that way', () => {
    const tabbed = '{\n\t"name": "x",\n\t"version": "1.0.0"\n}';
    assert.equal(
      manifestWithVersion(tabbed, '1.1.0', { own: true, dependencies: [] }),
      '{\n\t"name": "x",\n\t"version": "1.1.0"\n}',
    );
  });
});
