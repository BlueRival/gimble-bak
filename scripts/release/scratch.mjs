// A scratch folder: a new, empty folder for files that are needed for a short time, and its
// removal. Every scratch folder is made directly inside one folder with a fixed name. Only a
// folder directly inside that one is ever removed, so a wrong path removes nothing else.
//
// The base folder is resolved with realpath, exists, and lies at least two levels below the
// root of the file system. A path is changed only when its resolved form starts with the base
// followed by a separator.

import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';

const BASE_NAME = 'gimble-scratch';

// A folder nearer to the root of the file system than this holds too much to remove anything
// in it by a path that code built.
const LEAST_DEPTH = 2;

// The folder that holds every scratch folder, as the operating system resolves it. It is made
// when it is not there, and it stays: other runs use it at the same time.
function baseFolder(temporary) {
  // Node.js takes an empty path for the folder the process runs in.
  if (typeof temporary !== 'string' || temporary === '') {
    throw new Error(
      'The path of the folder for temporary files is empty. Pass the folder of the operating system for temporary files.',
    );
  }
  const base = join(realpathSync(temporary), BASE_NAME);
  const depth = base.split(sep).filter((part) => part !== '').length;
  if (depth < LEAST_DEPTH) {
    throw new Error(
      `${base} cannot hold scratch folders: it is less than ${String(LEAST_DEPTH)} levels ` +
        'below the root of the file system. Use a deeper folder for temporary files.',
    );
  }
  mkdirSync(base, { recursive: true });
  const resolved = realpathSync(base);
  if (resolved !== base) {
    throw new Error(`${base} cannot hold scratch folders: it is a link to ${resolved}. Remove the link.`);
  }
  return base;
}

// The parent folder is resolved and the name is put back on it, so a folder that is already
// gone still has a resolved path, and a name of ".." leads out of the base and is refused.
function removeIn(base, folder) {
  if (typeof folder !== 'string' || folder === '') {
    throw new Error('The path of the scratch folder to remove is empty. Pass the path that make returned.');
  }
  const resolved = join(realpathSync(dirname(folder)), basename(folder));
  if (!resolved.startsWith(`${base}${sep}`) || dirname(resolved) !== base) {
    throw new Error(`Refusing to remove ${resolved}: only a folder directly inside ${base} is a scratch folder.`);
  }
  rmSync(resolved, { recursive: true, force: true });
}

/**
 * Scratch folders inside `temporary`, the folder of the operating system for temporary files.
 * `make()` returns a new, empty folder. `remove(folder)` removes a folder that make returned,
 * with everything in it; one that is already gone is fine, and any other folder throws and
 * removes nothing.
 */
export function scratchIn(temporary) {
  return {
    // The separator at the end puts the new folder inside the base.
    make: () => mkdtempSync(`${baseFolder(temporary)}${sep}`),
    remove: (folder) => {
      removeIn(baseFolder(temporary), folder);
    },
  };
}

/** Scratch folders in RUNNER_TEMP under GitHub Actions, and in the temporary folder elsewhere. */
export function scratchFor(environment) {
  const runnerTemp = environment['RUNNER_TEMP'];
  return scratchIn(runnerTemp === undefined ? tmpdir() : runnerTemp);
}
