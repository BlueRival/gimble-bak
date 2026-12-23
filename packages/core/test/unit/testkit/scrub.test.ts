import { describe, expect, test } from 'vitest';
import { scrubOf } from '../../../src/testkit/scrub.js';

describe('scrubOf', () => {
  test('replaces each secret wherever it stands alone', () => {
    const scrub = scrubOf(['tok-abc', 't-42']);
    const text = JSON.stringify({ url: 'https://x.example.com/t-42/deals?key=tok-abc', owner: 't-42' });
    expect(JSON.parse(scrub(text))).toEqual({
      url: 'https://x.example.com/secret-2/deals?key=secret-1',
      owner: 'secret-2',
    });
  });

  test('leaves a secret that is part of a longer word or number', () => {
    const scrub = scrubOf(['1001', 'ab']);
    expect(scrub('{"a":21001,"b":10011,"c":"abc","d":"cab"}')).toBe('{"a":21001,"b":10011,"c":"abc","d":"cab"}');
  });

  test('keeps a number a number of the same length, so the JSON still parses', () => {
    const scrub = scrubOf(['20412345']);
    expect(JSON.parse(scrub('{"portalId":20412345,"path":"/20412345/x"}'))).toEqual({
      portalId: 90000001,
      path: '/90000001/x',
    });
  });

  test('replaces the longer of two secrets that overlap first', () => {
    const scrub = scrubOf(['abc', 'abc-def']);
    expect(scrub('"abc-def" "abc"')).toBe('"secret-2" "secret-1"');
  });

  test('treats characters of a regular expression in a secret as plain text', () => {
    const scrub = scrubOf(['a.c+d']);
    expect(scrub('"a.c+d" "abcd" "aXc+d"')).toBe('"secret-1" "abcd" "aXc+d"');
  });

  test('ignores empty secrets, and gives the same text back when there are none', () => {
    expect(scrubOf(['', ''])('{"a":""}')).toBe('{"a":""}');
  });
});
