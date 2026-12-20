// Prints the admin whose approval lets a pull request into the release queue, or nothing when
// no approval counts. HEAD is the head commit of the pull request now, BOT_NAME the login of
// the release bot, and APPROVALS a JSON list of approvals, each with the login, the role in
// the repository and the commit it was given on.

import { requiredText, runCommand } from './cli.mjs';
import { admittedBy } from './admission-rules.mjs';

const MAX_TEXT = 200;
const MAX_APPROVALS = 256;
const MAX_INPUT = 100_000;

const isText = (value) => typeof value === 'string' && value.length <= MAX_TEXT;

function approvalList(text) {
  const list = JSON.parse(text);
  const valid =
    Array.isArray(list) &&
    list.length <= MAX_APPROVALS &&
    list.every(
      (item) =>
        item !== null && typeof item === 'object' && isText(item.login) && isText(item.role) && isText(item.commit),
    );
  if (!valid) {
    throw new Error(
      `APPROVALS is not a list of approvals: expected a JSON list of at most ${String(MAX_APPROVALS)} ` +
        'items, each with the texts login, role and commit',
    );
  }
  return list.map(({ login, role, commit }) => ({ login, role, commit }));
}

/** The login to print, or '' when no approval counts. Throws when an input is not valid. */
export function main(environment) {
  // Only these variables, read by name: the rest of the environment may hold secrets.
  const head = requiredText(environment, 'HEAD', MAX_TEXT);
  const bot = requiredText(environment, 'BOT_NAME', MAX_TEXT);
  const approvals = approvalList(requiredText(environment, 'APPROVALS', MAX_INPUT));
  return admittedBy(approvals, head, bot) ?? '';
}

runCommand(import.meta.url, () => main(process.env));
