// The rules for a pull request description: exactly one change_scope line (revision, minor or
// major) and a change log section with at least one entry. Pure: the caller passes the text in.

import { softenedFaults } from './softened.mjs';

const SCOPES = ['revision', 'minor', 'major'];
const FIELD = /^change_scope:(.*)$/i;
const FENCE = /^\s*```/;
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const HEADING = /^##\s+(.*?)\s*$/;
const ENTRY = /^\s*[-*]\s+(\S.*?)\s*$/;

// Comments and fenced code blocks are dropped, so the template can explain a field, or show
// an example of it, without that text counting as the author's choice.
const visibleLines = (body) => {
  const visible = [];
  let inFence = false;
  for (const line of body.replaceAll('\r', '').replaceAll(COMMENT, '').split('\n')) {
    if (FENCE.test(line)) {
      inFence = !inFence;
    } else if (!inFence) {
      visible.push(line);
    }
  }
  return visible;
};

const readScope = (lines) => {
  const values = lines.flatMap((line) => {
    const value = FIELD.exec(line)?.[1];
    const trimmed = value?.trim() ?? '';
    return trimmed === '' ? [] : [trimmed];
  });
  if (values.length === 0) {
    throw new Error(
      'change_scope: missing. Add one line: "change_scope: revision", "change_scope: minor" or "change_scope: major".',
    );
  }
  if (values.length > 1) {
    throw new Error(`change_scope: given ${String(values.length)} times. Give it once.`);
  }
  const [value] = values;
  if (!SCOPES.includes(value)) {
    throw new Error(`change_scope: "${value}" is not valid. Use revision, minor or major.`);
  }
  return value;
};

const readChangeLog = (lines) => {
  const start = lines.findIndex((line) => HEADING.exec(line)?.[1].toLowerCase() === 'change log');
  if (start === -1) {
    throw new Error('Change log: missing. Add a "## Change log" section that lists what a user will notice.');
  }
  const entries = [];
  for (const line of lines.slice(start + 1)) {
    if (HEADING.test(line)) {
      break;
    }
    const entry = ENTRY.exec(line)?.[1];
    if (entry !== undefined) {
      entries.push(entry);
    }
  }
  if (entries.length === 0) {
    throw new Error('Change log: empty. List what a user will notice, or add one entry that starts with "Internal:".');
  }
  const softened = entries.flatMap(softenedFaults);
  if (softened.length > 0) {
    throw new Error(`Change log: ${softened.join('; ')}. State the number as measured.`);
  }
  return entries;
};

/**
 * The scope and change log entries of a pull request description. Throws an Error that says
 * what to fix when a rule is broken. A dependency bot cannot fill in the template, so its
 * updates count as a revision with nothing for users.
 */
export const checkDescription = (body, { dependencyUpdate = false } = {}) => {
  if (dependencyUpdate) {
    return { scope: 'revision', changeLog: ['Internal: dependency update.'] };
  }
  const lines = visibleLines(body);
  return { scope: readScope(lines), changeLog: readChangeLog(lines) };
};
