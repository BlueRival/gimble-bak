// Calls of git, and the identity of the bot that the commits of this automation carry.

import { execFileSync } from 'node:child_process';

// Generous: no name, email address or branch name comes near it.
const MAX_TEXT_LENGTH = 1000;

/**
 * Runs git in a repository and returns what it printed. A failure throws with git's own
 * message. `environment` adds to the environment of that one call.
 */
export function git(repo, args, environment = {}) {
  return execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ...environment },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** For a question git answers with its exit status. */
export function gitSucceeds(repo, args) {
  try {
    git(repo, args);
    return true;
  } catch {
    return false;
  }
}

const isText = (value) => typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT_LENGTH;

/**
 * The target branch as this clone knows it: what BASE_REF names, or origin/main when BASE_REF
 * is not set. Throws when BASE_REF is set and empty.
 */
export function baseRefOf(environment) {
  const value = environment['BASE_REF'];
  if (value === undefined) {
    return 'origin/main';
  }
  if (!isText(value)) {
    throw new Error(
      'BASE_REF is not valid. Name the target branch as this clone knows it, or leave BASE_REF out for origin/main.',
    );
  }
  return value;
}

/** The bot that BOT_NAME and BOT_EMAIL name. Throws when one of them is missing. */
export function botOf(environment) {
  const name = environment['BOT_NAME'];
  const email = environment['BOT_EMAIL'];
  if (!isText(name) || !isText(email)) {
    throw new Error('BOT_NAME and BOT_EMAIL are required');
  }
  return { name, email };
}

/** The bot as committer only: the commit keeps the author it has. */
export function committer(bot) {
  return { GIT_COMMITTER_NAME: bot.name, GIT_COMMITTER_EMAIL: bot.email };
}

/**
 * The commits this automation writes carry the bot as author and committer. They go in as
 * environment variables: git prefers them over its configuration, so an identity inherited
 * from the caller cannot replace the bot.
 */
export function identity(bot) {
  return { GIT_AUTHOR_NAME: bot.name, GIT_AUTHOR_EMAIL: bot.email, ...committer(bot) };
}
