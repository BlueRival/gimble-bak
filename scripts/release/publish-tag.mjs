// Prints the npm tag to publish a release under: latest, or previous when npm's latest already
// points at a higher version. VERSION is the version of the release (when it is not set, the
// version of the published packages in the working directory), LATEST the version npm's
// latest tag points at now.

import { requiredText, runCommand } from './cli.mjs';
import { releaseVersion } from './packages.mjs';
import { publishTag } from './rules.mjs';

const MAX_VERSION_LENGTH = 100;

/** The tag for the release that `environment` names. Throws when it cannot be settled. */
export function main(environment, repo) {
  // Only these variables, read by name: the rest of the environment may hold secrets.
  const version = releaseVersion(environment, repo);
  const latest = requiredText(environment, 'LATEST', MAX_VERSION_LENGTH);
  return publishTag(version, latest);
}

runCommand(import.meta.url, () => main(process.env, process.cwd()));
