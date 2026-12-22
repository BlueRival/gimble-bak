// Finds the comments that switch a lint rule off for the code next to them. oxlint has no setting that refuses them, so
// scripts/check-suppressions.mjs reads the text of every file. An exception is a rule in .oxlintrc.json, with its
// reason beside it.

const SUPPRESSION = /(?:eslint|oxlint)-(?:disable|enable)/;

/** The numbers of the lines that switch a lint rule off or on. The first line is 1. */
export const suppressionLines = (text) =>
  text.split('\n').flatMap((line, index) => (SUPPRESSION.test(line) ? [index + 1] : []));
