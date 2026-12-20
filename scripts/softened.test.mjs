import { describe, expect, it } from 'vitest';
import { softenedFaults } from './softened.mjs';

describe('softenedFaults', () => {
  it('refuses a number or a date softened by a hedge word, as the website does', () => {
    expect(softenedFaults('Tests run about 30% faster.')).toEqual(['"about 3" softens a number or a date']);
    expect(softenedFaults('Roughly 5 calls, nearly one year, around 2026.')).toEqual([
      '"Roughly" softens a number or a date',
      '"nearly one" softens a number or a date',
      '"around 2" softens a number or a date',
    ]);
  });

  it('lets a hedge word through when no number follows it, and inside quotation marks', () => {
    expect(softenedFaults('Almost as fast. Talks about 3 things only as "about 3".')).toEqual([
      '"about 3" softens a number or a date',
    ]);
    expect(softenedFaults('A source says "approximately 9 of 10".')).toEqual([]);
    expect(softenedFaults('Read about the limits.')).toEqual([]);
  });
});
