// The rules that turn a scope and the versions already released into the next version. Nothing
// here reads a file, git or the network, so every rule is tested without them.
//
// Version zero: while a version is below 0.1.0 (major 0 and minor 0), every scope raises the
// patch, so the package can change in any way without leaving 0.0.x. From 0.1.0 on, a revision
// raises the patch, a minor the minor and a major the major.

export const SCOPES = ['revision', 'minor', 'major'];

// Generous: no package name or version comes near it.
const MAX_TEXT_LENGTH = 1000;
const MAX_VERSION_LENGTH = 50;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

/** The scope a text names. Throws when it names none. */
export function parseScope(text) {
  if (!SCOPES.includes(text)) {
    throw new Error(`scope "${String(text)}" is not revision, minor or major`);
  }
  return text;
}

// A version X.Y.Z as its three numbers, or undefined when the text is anything else.
function versionParts(text) {
  if (typeof text !== 'string' || text.length > MAX_VERSION_LENGTH) {
    return undefined;
  }
  const match = VERSION.exec(text);
  if (match === null) {
    return undefined;
  }
  const parts = match.slice(1).map(Number);
  return parts.every(Number.isSafeInteger) ? parts : undefined;
}

function parseVersion(text) {
  const parts = versionParts(text);
  if (parts === undefined) {
    throw new Error(`version "${String(text)}" is not X.Y.Z`);
  }
  return parts;
}

// The heading of a release in a change log, with its version and its day.
const RELEASE = /^## (\S+) - (\d{4}-\d{2}-\d{2})\s*$/u;

/**
 * A release as a change log shows it: its heading `## <version> - <yyyy-mm-dd>`, then its
 * entries as a list.
 */
export function releaseSection({ version, date, entries }) {
  return [`## ${version} - ${date}`, '', ...entries.map((each) => `- ${each}`)].join('\n');
}

/**
 * A change log with `release` as its newest release: under what the text holds before its
 * first release, and above the releases it has. A text whose newest release has the same
 * version gets that release replaced, so writing a release twice changes nothing.
 */
export function withRelease(text, release) {
  const lines = text.split('\n');
  const starts = lines.flatMap((line, index) => (RELEASE.test(line) ? [index] : []));
  const [first = lines.length, second = lines.length] = starts;
  const same = RELEASE.exec(lines[first] ?? '')?.[1] === release.version;
  const parts = [
    lines.slice(0, first).join('\n').trim(),
    releaseSection(release),
    lines
      .slice(same ? second : first)
      .join('\n')
      .trim(),
  ];
  return `${parts.filter((part) => part !== '').join('\n\n')}\n`;
}

/** The version that follows `current` for a change of the given scope. */
export function nextVersion(current, scope) {
  const [major, minor, revision] = parseVersion(current);
  parseScope(scope);
  if (major === 0 && minor === 0) {
    return `0.0.${String(revision + 1)}`;
  }
  const next = {
    revision: [major, minor, revision + 1],
    minor: [major, minor + 1, 0],
    major: [major + 1, 0, 0],
  };
  return next[scope].join('.');
}

function compare(a, b) {
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return a[index] - b[index];
    }
  }
  return 0;
}

/**
 * The highest X.Y.Z in the list. Anything else in the list is skipped, so a tag with a suffix
 * such as -rc.1 never counts as a release.
 */
export function highestVersion(versions) {
  const sorted = versions
    .map(versionParts)
    .filter((parts) => parts !== undefined)
    .toSorted(compare);
  const highest = sorted.at(-1);
  return highest === undefined ? '0.0.0' : highest.join('.');
}

/**
 * The part of a package.json that these rules read: its name, its version, and whether it is
 * private. npm owns the format of the file, and the file holds much more, which passes.
 */
/**
 * The text of a package.json with `version` written in: as the package's own version when `own`,
 * and as the range ^version of each of `dependencies` (field.name keys, as workspaceDependents
 * gives them). Every other field, the order of the fields, the indentation and a final newline
 * stay as they were.
 */
export function manifestWithVersion(text, version, { own, dependencies }) {
  const file = JSON.parse(text);
  const next = own ? { ...file, version } : { ...file };
  for (const key of dependencies) {
    const dot = key.indexOf('.');
    const field = key.slice(0, dot);
    next[field] = { ...next[field], [key.slice(dot + 1)]: `^${version}` };
  }
  const indent = /^\{\r?\n([ \t]+)/.exec(text)?.[1] ?? '  ';
  return JSON.stringify(next, null, indent) + (text.endsWith('\n') ? '\n' : '');
}

export function parseManifest(text) {
  const file = JSON.parse(text);
  if (file === null || typeof file !== 'object' || Array.isArray(file)) {
    throw new Error('package.json is not valid: it is not an object');
  }
  for (const field of ['name', 'version']) {
    const value = file[field];
    if (typeof value !== 'string' || value === '' || value.length > MAX_TEXT_LENGTH) {
      throw new Error(
        `package.json is not valid: ${field} is not a text of 1 to ${String(MAX_TEXT_LENGTH)} characters`,
      );
    }
  }
  return { name: file.name, version: file.version, private: file.private === true };
}

/**
 * The one version that all packages hold. Throws when there is no package, or when they do not
 * hold the same version; the message names each package and its version.
 */
export function sharedVersion(packages) {
  const [first] = packages;
  if (first === undefined) {
    throw new Error('No published package found. A package is published unless its package.json has "private": true.');
  }
  if (packages.some((item) => item.version !== first.version)) {
    const lines = packages.map((item) => `  ${item.name}: ${item.version}`).join('\n');
    throw new Error(`The published packages must all hold the same version:\n${lines}`);
  }
  return first.version;
}

/** The npm tag a release is published under: latest, or previous. */
export function publishTag(version, latest) {
  const order = compare(parseVersion(version), parseVersion(latest));
  if (order === 0) {
    throw new Error(`${version} is already on npm`);
  }
  return order > 0 ? 'latest' : 'previous';
}

/**
 * The version just below `version` among the tagged versions, when it is not on npm yet.
 * Releases are published in the order of their versions, so this one has to wait for it.
 * Undefined when there is no version below, or it is published.
 */
export function unpublishedPredecessor(version, tagged, published) {
  const current = parseVersion(version);
  const below = highestVersion(
    tagged.filter((tag) => {
      const parts = versionParts(tag);
      return parts !== undefined && compare(parts, current) < 0;
    }),
  );
  return below === '0.0.0' || published.includes(below) ? undefined : below;
}
