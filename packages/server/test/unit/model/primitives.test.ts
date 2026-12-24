import { describe, expect, test } from 'vitest';
import { Decimal, Instant, LocalDate, Money } from '../../../src/model/primitives.js';

describe('Decimal', () => {
  test.each(['0', '-12.50', '0.001', '123456789012345678901234567890.10'])('keeps %s exactly', (text) => {
    expect(Decimal.parse(text)).toBe(text);
  });

  test.each(['', '01', '+1', '1e3', '.5', '1.', '1,000', ' 1'])('refuses "%s"', (text) => {
    expect(Decimal.safeParse(text).success).toBe(false);
  });
});

describe('LocalDate', () => {
  test.each(['2024-02-29', '2000-02-29', '0099-12-31'])('accepts %s', (text) => {
    expect(LocalDate.parse(text)).toBe(text);
  });

  test.each(['2026-02-30', '2026-02-29', '1900-02-29', '2026-13-01', '2026-04-31', '2026-00-10', '2026-1-1'])(
    'refuses %s',
    (text) => {
      expect(LocalDate.safeParse(text).success).toBe(false);
    },
  );
});

describe('Instant', () => {
  test.each(['2026-12-13T07:10:00Z', '2026-12-13T23:59:59.123Z'])('accepts %s', (text) => {
    expect(Instant.parse(text)).toBe(text);
  });

  test.each([
    '2026-12-13T07:10:00',
    '2026-12-13T07:10:00+01:00',
    '2026-02-30T07:10:00Z',
    '2026-12-13T24:00:00Z',
    '2026-12-13T07:60:00Z',
    '2026-12-13T07:10:00.1234Z',
  ])('refuses %s', (text) => {
    expect(Instant.safeParse(text).success).toBe(false);
  });
});

describe('Money', () => {
  test('may have no currency', () => {
    expect(Money.parse({ amount: '10.00' })).toEqual({ amount: '10.00' });
  });

  test('refuses a misspelled field and names it', () => {
    const result = Money.safeParse({ amount: '10.00', curency: 'USD' });

    expect(result.error?.issues).toMatchObject([{ code: 'unrecognized_keys', keys: ['curency'] }]);
  });

  test('refuses undefined in place of an absent field, so a record is the same after JSON', () => {
    expect(Money.safeParse({ amount: '10.00', currency: undefined }).success).toBe(false);
  });
});
