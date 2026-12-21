// Prints what the required checks mean for the release queue (check-rules.mjs): "pass", "wait",
// "failed: <names>" or "rerun: <run ids>". CHECKS is the JSON list that
// `gh pr checks --json name,bucket,startedAt,link` gives, SINCE the time this turn began, and RERUN
// "true" once the queue ran the old failures again in this turn.

import { requiredText, runCommand } from './cli.mjs';
import { checksVerdict } from './check-rules.mjs';

const MAX_TEXT = 1000;
const MAX_CHECKS = 256;
const MAX_INPUT = 1_000_000;
const FIELDS = ['name', 'bucket', 'startedAt', 'link'];
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u;

const isText = (value) => typeof value === 'string' && value.length <= MAX_TEXT;

function checkList(text) {
  const list = JSON.parse(text);
  const valid =
    Array.isArray(list) &&
    list.length <= MAX_CHECKS &&
    list.every((item) => item !== null && typeof item === 'object' && FIELDS.every((field) => isText(item[field])));
  if (!valid) {
    throw new Error(
      `CHECKS is not a list of checks: expected a JSON list of at most ${String(MAX_CHECKS)} items, ` +
        'each with the texts name, bucket, startedAt and link',
    );
  }
  return list.map(({ name, bucket, startedAt, link }) => ({ name, bucket, startedAt, link }));
}

const lines = {
  pass: () => 'pass',
  wait: () => 'wait',
  failed: (result) => `failed: ${result.names.join(', ')}`,
  rerun: (result) => `rerun: ${result.runs.join(' ')}`,
};

/** The line to print. Throws when an input is not valid. */
export function main(environment) {
  // Only these variables, read by name: the rest of the environment may hold secrets.
  const since = requiredText(environment, 'SINCE', MAX_TEXT);
  const rerun = requiredText(environment, 'RERUN', MAX_TEXT);
  if (!INSTANT.test(since) || Number.isNaN(Date.parse(since))) {
    throw new Error('SINCE is not valid: expected a time such as 2026-12-21T18:00:00Z');
  }
  if (rerun !== 'true' && rerun !== 'false') {
    throw new Error('RERUN is not valid: expected true or false');
  }
  const result = checksVerdict(checkList(requiredText(environment, 'CHECKS', MAX_INPUT)), since, rerun === 'true');
  return lines[result.verdict](result);
}

runCommand(import.meta.url, () => main(process.env));
