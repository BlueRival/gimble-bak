import { describe, expect, test } from 'vitest';
import { searchValues } from '../../../src/testkit/live-object.js';

describe('searchValues', () => {
  test('takes the first email and phone, and the domain and name', () => {
    const written = { name: 'A', domain: 'a.example', emails: [{ address: 'a@a.example' }], phones: [{ number: '1' }] };
    expect([searchValues.name(written), searchValues.domain(written)]).toEqual(['A', 'a.example']);
    expect([searchValues.email(written), searchValues.phone(written)]).toEqual(['a@a.example', '1']);
  });

  test('gives nothing for a list that is missing, empty or holds no object', () => {
    expect(searchValues.email({})).toBeUndefined();
    expect(searchValues.phone({ phones: [] })).toBeUndefined();
    expect(searchValues.phone({ phones: ['1'] })).toBeUndefined();
  });
});
