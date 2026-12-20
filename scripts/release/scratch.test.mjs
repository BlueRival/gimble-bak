import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { describe, it } from 'vitest';
import { scratchFor, scratchIn } from './scratch.mjs';

const scratch = scratchIn(tmpdir());

describe('a scratch folder', () => {
  it('is new and empty, inside the one folder that holds them all', () => {
    const first = scratch.make();
    const second = scratch.make();

    assert.notEqual(first, second);
    assert.deepEqual(readdirSync(first), []);
    assert.equal(basename(dirname(first)), 'gimble-scratch');
    assert.equal(dirname(second), dirname(first));

    scratch.remove(first);
    scratch.remove(second);
  });

  it('is removed with everything in it, and removing it again is fine', () => {
    const folder = scratch.make();
    mkdirSync(join(folder, 'inner'));
    writeFileSync(join(folder, 'inner', 'file'), 'text');

    scratch.remove(folder);
    scratch.remove(folder);

    assert.equal(existsSync(folder), false);
  });

  it('is made inside RUNNER_TEMP when it is set, and refused when it is set and empty', () => {
    const outer = scratch.make();
    const inside = scratchFor({ RUNNER_TEMP: outer });
    const folder = inside.make();

    assert.equal(dirname(dirname(folder)), outer);
    assert.throws(() => scratchFor({ RUNNER_TEMP: '' }).make(), /path of the folder for temporary files is empty/u);

    inside.remove(folder);
    scratch.remove(outer);
  });
});

describe('removing a folder that is not a scratch folder', () => {
  it.each([
    ['the folder that holds the scratch folders', (folder) => dirname(folder)],
    ['a path that leaves a scratch folder with ..', (folder) => `${folder}${sep}..`],
  ])('refuses %s', (_what, pathOf) => {
    const folder = scratch.make();
    const target = pathOf(folder);
    const base = dirname(folder);

    assert.throws(
      () => {
        scratch.remove(target);
      },
      { message: `Refusing to remove ${base}: only a folder directly inside ${base} is a scratch folder.` },
    );
    assert.equal(existsSync(folder), true);

    scratch.remove(folder);
  });

  it('refuses a folder inside a scratch folder', () => {
    const folder = scratch.make();
    const inner = join(folder, 'inner');
    mkdirSync(inner);

    assert.throws(() => {
      scratch.remove(inner);
    }, /Refusing to remove .*inner: only a folder directly inside/u);
    assert.equal(existsSync(inner), true);

    scratch.remove(folder);
  });

  it('refuses an empty path', () => {
    assert.throws(
      () => {
        scratch.remove('');
      },
      { message: 'The path of the scratch folder to remove is empty. Pass the path that make returned.' },
    );
  });
});

describe('the folder that holds the scratch folders', () => {
  it('is refused when the folder for temporary files has an empty path', () => {
    assert.throws(() => scratchIn('').make(), /path of the folder for temporary files is empty/u);
  });

  it('is refused directly below the root of the file system', () => {
    assert.throws(() => scratchIn(sep).make(), {
      message:
        `${sep}gimble-scratch cannot hold scratch folders: it is less than 2 levels ` +
        'below the root of the file system. Use a deeper folder for temporary files.',
    });
  });

  it('is refused when a link stands in its place', () => {
    const temporary = scratch.make();
    const elsewhere = scratch.make();
    const link = join(temporary, 'gimble-scratch');
    symlinkSync(elsewhere, link);

    assert.throws(() => scratchIn(temporary).make(), {
      message: `${link} cannot hold scratch folders: it is a link to ${elsewhere}. Remove the link.`,
    });
    assert.deepEqual(readdirSync(elsewhere), []);

    scratch.remove(temporary);
    scratch.remove(elsewhere);
  });
});
