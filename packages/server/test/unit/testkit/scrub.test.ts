import { describe, expect, test } from 'vitest';
import { scrubEmails, scrubHosts, scrubOf } from '../../../src/testkit/scrub.js';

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

describe('scrubHosts', () => {
  const scrub = scrubHosts(['login.example.com', '*.my.example.com']);

  test('replaces the name of the account in its own address, wherever it stands', () => {
    const text = 'https://acme-7.my.example.com/x, ACME-7.my.example.com and acme-7.eu.my.example.com';
    expect(scrub(text)).toBe(
      'https://example-co.my.example.com/x, example-co.my.example.com and example-co.eu.my.example.com',
    );
  });

  test('leaves the addresses that every account shares, and others', () => {
    const text = 'https://login.example.com/x https://my.example.com https://acme.my.example.com.au';
    expect(scrub(text)).toBe(text);
    expect(scrubHosts(['api.my.example.com', '*.my.example.com'])('api.my.example.com')).toBe('api.my.example.com');
  });
});

describe('scrubEmails', () => {
  test('replaces the email address of a person, and keeps the made up ones', () => {
    const text = JSON.stringify({ owner: 'pat.o+x@acme.co.uk', email: 'a@example.com', other: 'b@mail.example.org' });
    expect(JSON.parse(scrubEmails(text))).toEqual({
      owner: 'person@example.com',
      email: 'a@example.com',
      other: 'b@mail.example.org',
    });
  });

  test('leaves the name of a property that holds an at sign', () => {
    const text = '{"owner@odata.bind":"/users(1)"}';
    expect(scrubEmails(text)).toBe(text);
  });
});
