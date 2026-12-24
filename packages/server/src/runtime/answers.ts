import type { Outcome } from '../contract/outcome.js';
import type { Issue } from '../model/errors.js';
import type { InputField } from '../model/setup.js';
import { invalid } from './checks.js';

export type Answers = Readonly<Record<string, string>>;

function problemOf({ type, required, options = [] }: InputField, answer: string): string | undefined {
  if (answer === '') return required ? 'This answer is required.' : undefined;
  const isOffered = type !== 'choice' || options.some(({ value }) => value === answer);
  return isOffered ? undefined : 'This answer is not one of the options.';
}

/** Checks the answers to a form. Gives the ones that were filled in, and none that the form did not ask for. */
export function checkAnswers(fields: readonly InputField[], input: Answers): Outcome<Answers> {
  const given = new Map(Object.entries(input));
  const answers = fields.map((field) => ({ field, answer: given.get(field.key) ?? '' }));
  const issues = answers.flatMap(({ field, answer }): readonly Issue[] => {
    const message = problemOf(field, answer);
    return message === undefined ? [] : [{ path: field.key, message }];
  });
  if (issues.length > 0) return invalid(issues);
  const filled = answers.filter(({ answer }) => answer !== '');
  return { ok: true, value: Object.fromEntries(filled.map(({ field, answer }) => [field.key, answer])) };
}
