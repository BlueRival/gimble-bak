// The published packages of the repository: the workspace packages whose package.json does not
// have "private": true. They all hold one version. A source is where the files are read from:
// the files on disk, or the files of a commit.

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { git, gitBlobs } from './git.mjs';
import { parseManifest, sharedVersion } from './rules.mjs';

const MAX_VERSION_LENGTH = 100;

/** The files in the working tree of `repo`. */
export function diskSource(repo) {
  return {
    read: (path) => {
      try {
        return readFileSync(join(repo, path), 'utf8');
      } catch {
        return undefined;
      }
    },
    folders: (path) => {
      try {
        return readdirSync(join(repo, path), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name);
      } catch {
        return [];
      }
    },
  };
}

// The package.json files are read here; no other file of a commit is.
const MANIFEST = 'package.json';

/**
 * The files of `ref`, a branch or commit of `repo`. Reads the list of files with one git
 * process and every package.json with a second one, so the cost does not grow with the number
 * of packages.
 */
export function gitSource(repo, ref) {
  // With -z each entry is "<mode> <type> <id>\t<path>", and a path is never quoted.
  const entries = git(repo, ['ls-tree', '-r', '-z', ref])
    .split('\0')
    .filter((line) => line !== '')
    .map((line) => {
      const tab = line.indexOf('\t');
      return { id: line.slice(0, tab).split(' ')[2], path: line.slice(tab + 1) };
    });
  const manifests = entries.filter((entry) => basename(entry.path) === MANIFEST);
  const texts = gitBlobs(
    repo,
    manifests.map((entry) => entry.id),
  );
  const files = new Map(manifests.map((entry, index) => [entry.path, texts[index]]));
  return {
    read: (path) => files.get(path),
    folders: (path) => {
      const inside = entries.filter((entry) => entry.path.startsWith(`${path}/`));
      const names = inside
        .map((entry) => entry.path.slice(path.length + 1).split('/'))
        .filter((parts) => parts.length > 1);
      return [...new Set(names.map((parts) => parts[0]))];
    },
  };
}

// The workspace folders, from the "workspaces" list of the root package.json. A pattern is a
// folder, or a folder and /* for every folder in it. A folder that two patterns match counts once,
// at its first place, as npm does.
function workspaceFolders(source) {
  const text = source.read('package.json');
  if (text === undefined) {
    throw new Error('package.json not found at the root of the repository');
  }
  const patterns = JSON.parse(text).workspaces;
  if (!Array.isArray(patterns) || patterns.some((pattern) => typeof pattern !== 'string')) {
    throw new Error('package.json has no "workspaces" list of folders');
  }
  const folders = patterns.flatMap((pattern) =>
    pattern.endsWith('/*')
      ? source
          .folders(pattern.slice(0, -2))
          .toSorted()
          .map((name) => `${pattern.slice(0, -2)}/${name}`)
      : [pattern],
  );
  return [...new Set(folders)];
}

/** The published packages: name, version and folder of each, in the order of their folders. */
export function publishedPackages(source) {
  return workspaceFolders(source).flatMap((folder) => {
    const text = source.read(`${folder}/package.json`);
    if (text === undefined) {
      return [];
    }
    const manifest = parseManifest(text);
    return manifest.private ? [] : [{ name: manifest.name, version: manifest.version, folder }];
  });
}

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

/**
 * The workspace packages, private ones included, that depend on one of `published`: the name and
 * folder of each, and the dependency keys (field.name) to move.
 */
export function workspaceDependents(source, published) {
  const names = new Set(published.map((item) => item.name));
  return workspaceFolders(source).flatMap((folder) => {
    const text = source.read(`${folder}/package.json`);
    if (text === undefined) {
      return [];
    }
    const file = JSON.parse(text);
    const dependencies = DEPENDENCY_FIELDS.flatMap((field) => {
      const list = file[field];
      return list !== null && typeof list === 'object'
        ? Object.keys(list)
            .filter((name) => names.has(name))
            .map((name) => `${field}.${name}`)
        : [];
    });
    return dependencies.length === 0 ? [] : [{ name: parseManifest(text).name, folder, dependencies }];
  });
}

/** The one version that all published packages hold in `source`. */
export function publishedVersion(source) {
  return sharedVersion(publishedPackages(source));
}

/**
 * The version of a release: VERSION when it is set, else the version of the published
 * packages in the working tree of `repo`.
 */
export function releaseVersion(environment, repo) {
  const value = environment['VERSION'];
  if (value === undefined) {
    return publishedVersion(diskSource(repo));
  }
  if (value === '' || value.length > MAX_VERSION_LENGTH) {
    throw new Error('VERSION is not valid: give a version X.Y.Z, or leave VERSION out to read it from the packages');
  }
  return value;
}
