import { describe, expect, it } from 'vitest';
import { checkDescription } from './description.mjs';

const body = (scope, log = '- Adds `connect`.') =>
  `## What changes\n\nText.\n\n## Checked\n\nnpm test\n\n## Change log\n\n${log}\n\n## Change scope\n\n${scope}\n`;

describe('checkDescription', () => {
  it('reads the scope and the change log entries', () => {
    expect(checkDescription(body('change_scope: minor'))).toEqual({ scope: 'minor', changeLog: ['Adds `connect`.'] });
  });

  it('fails when change_scope is missing or left blank, as in the template', () => {
    expect(() => checkDescription(body(''))).toThrow('change_scope: missing');
    expect(() => checkDescription(body('change_scope:  '))).toThrow('change_scope: missing');
  });

  it('fails when change_scope is given twice', () => {
    expect(() => checkDescription(body('change_scope: minor\nchange_scope: revision'))).toThrow('given 2 times');
  });

  it('fails on a scope that is not revision, minor or major', () => {
    expect(() => checkDescription(body('change_scope: patch'))).toThrow('"patch" is not valid');
  });

  it('ignores the field inside comments and fenced code, as the template explains it', () => {
    const text = body('<!--\nchange_scope: major\n-->\n```\nchange_scope: minor\n```\nchange_scope: revision');
    expect(checkDescription(text).scope).toBe('revision');
  });

  it('fails when the change log section is missing', () => {
    expect(() => checkDescription('## Change scope\n\nchange_scope: revision\n')).toThrow('Change log: missing');
  });

  it('fails when the change log has no entry, comments not counted', () => {
    expect(() => checkDescription(body('change_scope: revision', '<!-- - an example -->'))).toThrow(
      'Change log: empty',
    );
  });

  it('accepts an Internal: entry for a change with nothing for users', () => {
    expect(checkDescription(body('change_scope: revision', '- Internal: faster tests.')).changeLog).toEqual([
      'Internal: faster tests.',
    ]);
  });

  it('reads Windows line ends', () => {
    expect(checkDescription(body('change_scope: major').replaceAll('\n', '\r\n')).scope).toBe('major');
  });

  it('gives a dependency update without the fields a revision with an Internal: entry', () => {
    expect(checkDescription('Bumps zod.', { dependencyUpdate: true })).toEqual({
      scope: 'revision',
      changeLog: ['Internal: dependency update.'],
    });
  });
});

describe('checkDescription and softened numbers', () => {
  it('fails on a change log entry that softens a number, because the website refuses the history page', () => {
    expect(() => checkDescription(body('change_scope: revision', '- Tests run about 30% faster.'))).toThrow(
      'Change log: "about 3" softens a number or a date',
    );
  });
});
