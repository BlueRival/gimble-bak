// Fails when the version just below this release has a tag but is not on npm yet, so that
// releases are published in the order of their versions and npm's latest tag only moves up.
// VERSION is the version of this release (when it is not set, the version of the published
// packages in the working directory), TAGS the version tags of the repository, one per line,
// and PUBLISHED the versions of the package on npm, as `npm view <package> versions --json`
// prints them. The published packages share one version, so one package stands for all.

import { requiredText, runCommand } from './cli.mjs';
import { releaseVersion } from './packages.mjs';
import { unpublishedPredecessor } from './rules.mjs';

const MAX_LIST_LENGTH = 1_000_000;

function versionList(text) {
  const list = JSON.parse(text);
  if (!Array.isArray(list) || list.some((item) => typeof item !== 'string')) {
    throw new Error('PUBLISHED is not a list of versions: expected a JSON list of texts');
  }
  return list;
}

/** Returns '' when this release may go on. Throws, naming the release to publish first, when not. */
export function main(environment, repo) {
  // Only these variables, read by name: the rest of the environment may hold secrets.
  const version = releaseVersion(environment, repo);
  const tags = requiredText(environment, 'TAGS', MAX_LIST_LENGTH);
  const published = versionList(requiredText(environment, 'PUBLISHED', MAX_LIST_LENGTH));
  const tagged = tags
    .split('\n')
    .filter((tag) => tag.startsWith('v'))
    .map((tag) => tag.slice(1));
  const first = unpublishedPredecessor(version, tagged, published);
  if (first !== undefined) {
    throw new Error(
      `${first} is not on npm yet. Releases are published in order: run the release of ` +
        `v${first} first, then run this one again.`,
    );
  }
  return '';
}

runCommand(import.meta.url, () => main(process.env, process.cwd()));
