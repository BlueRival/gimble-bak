import { describe, expect, it } from 'vitest';
import { CurrencyCode, CustomFieldChange, FieldDefinition } from '@gimble/server';
import { readValue, writeValue } from '../../src/map/values.js';

const field = (type: string, extra: object = {}) =>
  FieldDefinition.parse({
    objectType: 'company',
    key: 'k',
    label: 'K',
    type,
    custom: true,
    required: false,
    readOnly: false,
    ...extra,
  });
const change = (given: object) => CustomFieldChange.parse(given);
const usd = CurrencyCode.parse('USD');

describe('readValue', () => {
  it('reads money in its own currency, else in the default, else with no currency', () => {
    expect(readValue(field('money'), { value: 5, currency: 'EUR' }, usd)).toEqual({
      type: 'money',
      value: { amount: '5', currency: 'EUR' },
    });
    expect(readValue(field('money'), { value: 5 }, usd)).toEqual({
      type: 'money',
      value: { amount: '5', currency: 'USD' },
    });
    expect(readValue(field('money'), { value: 5 }, undefined)).toEqual({ type: 'money', value: { amount: '5' } });
  });

  it('skips money, numbers and ids in shapes Pipedrive does not use', () => {
    expect(readValue(field('money'), [5], usd)).toBeUndefined();
    expect(readValue(field('money'), { value: '5' }, usd)).toBeUndefined();
    expect(readValue(field('number'), '5', usd)).toBeUndefined();
    expect(readValue(field('enum'), true, usd)).toBeUndefined();
    expect(readValue(field('multi_enum'), 1, usd)).toBeUndefined();
  });

  it('reads option keys and references given as text, with no object type when the field names none', () => {
    expect(readValue(field('enum'), '3', usd)).toEqual({ type: 'enum', value: '3' });
    expect(readValue(field('reference'), 3, usd)).toEqual({ type: 'reference', value: { id: '3' } });
  });
});

describe('writeValue', () => {
  it('sends money without a currency when none is given', () => {
    const got = writeValue(change({ type: 'money', value: { amount: '5' } }));
    expect(got).toEqual({ ok: true, value: { value: 5 } });
  });

  it('refuses a set whose keys are not whole numbers', () => {
    expect(writeValue(change({ type: 'multi_enum', value: ['1', 'x'] }))).toMatchObject({ ok: false });
  });

  it('empties text with null and keeps other text', () => {
    expect(writeValue(change({ type: 'text', value: '' }))).toEqual({ ok: true, value: null });
    expect(writeValue(change({ type: 'text', value: 'Blue' }))).toEqual({ ok: true, value: 'Blue' });
  });
});
