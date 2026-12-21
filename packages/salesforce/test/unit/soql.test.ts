import { describe, expect, it } from 'vitest';
import { soqlContaining, soqlText } from '../../src/soql.js';

describe('soqlText', () => {
  it('quotes text, escaping quotes and backslashes', () => {
    expect(soqlText(`O'Brien "Co" \\ Sons`)).toBe(`'O\\'Brien \\"Co\\" \\\\ Sons'`);
  });

  it('writes control characters as unicode escapes, so a value cannot end the line or the query', () => {
    expect(soqlText('a\nb\tc\u0000')).toBe(`'a\\u000ab\\u0009c\\u0000'`);
  });

  it('leaves the LIKE wildcards alone in an equality', () => {
    expect(soqlText('50%_off')).toBe(`'50%_off'`);
  });
});

describe('soqlContaining', () => {
  it('matches the text anywhere, with its wildcards matched as themselves', () => {
    expect(soqlContaining(`my_site%.com`)).toBe(`'%my\\_site\\%.com%'`);
  });

  it('escapes quotes and backslashes as in an equality', () => {
    expect(soqlContaining(`it's\\`)).toBe(`'%it\\'s\\\\%'`);
  });
});
