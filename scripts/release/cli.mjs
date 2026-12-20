// What the release scripts share when they run as commands: reading a variable, and reporting
// an error as a message and an exit status.

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The text of a required variable. Throws, naming the variable, when it is missing or too long. */
export function requiredText(environment, name, maxLength) {
  const value = environment[name];
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new Error(`${name} is not valid: it is missing or longer than ${String(maxLength)} characters`);
  }
  return value;
}

/**
 * Runs `work` when the module at `moduleUrl` is the script node was started with, not when it
 * is imported. It prints what `work` returns, if anything, and on an error prints its message
 * after `prefix` and sets the exit status to 1.
 */
export function runCommand(moduleUrl, work, prefix = '') {
  if (process.argv[1] === undefined || realpathSync(process.argv[1]) !== fileURLToPath(moduleUrl)) {
    return;
  }
  try {
    const output = work();
    if (output !== '') {
      console.log(output);
    }
  } catch (caught) {
    if (!(caught instanceof Error)) {
      throw caught;
    }
    console.error(`${prefix}${caught.message}`);
    process.exitCode = 1;
  }
}
