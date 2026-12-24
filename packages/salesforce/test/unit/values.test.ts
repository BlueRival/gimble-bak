import { CurrencyCode, CustomFieldChange, FieldDefinition } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { readValue, writeValue } from '../../src/map/values.js';

const define = (type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'company',
    key: 'F__c',
    label: 'F',
    type,
    custom: true,
    required: false,
    readOnly: false,
    ...rest,
  });

describe('readValue', () => {
  it('reads numbers as decimals, and an amount in the currency it is given', () => {
    expect(readValue(define('number'), 12.5, undefined)).toEqual({ type: 'number', value: '12.5' });
    expect(readValue(define('percent'), 7, undefined)).toEqual({ type: 'percent', value: '7' });
    expect(readValue(define('money'), 1000, CurrencyCode.parse('EUR'))).toEqual({
      type: 'money',
      value: { amount: '1000', currency: 'EUR' },
    });
    expect(readValue(define('money'), 1000, undefined)).toEqual({ type: 'money', value: { amount: '1000' } });
  });

  it('splits a multi-select picklist on semicolons', () => {
    expect(readValue(define('multi_enum'), 'Gold;Silver', undefined)).toEqual({
      type: 'multi_enum',
      value: ['Gold', 'Silver'],
    });
  });

  it('reads a dateTime with an offset without a colon as an instant, and a date as it is', () => {
    expect(readValue(define('datetime'), '2026-03-01T10:00:00.000+0100', undefined)).toEqual({
      type: 'datetime',
      value: '2026-03-01T09:00:00.000Z',
    });
    expect(readValue(define('date'), '2026-03-01', undefined)).toEqual({ type: 'date', value: '2026-03-01' });
  });

  it('reads a reference with its unified object, and a user as an id', () => {
    expect(readValue(define('reference', { referenceTo: ['company'] }), '001000000000001AAA', undefined)).toEqual({
      type: 'reference',
      value: { objectType: 'company', id: '001000000000001AAA' },
    });
    expect(readValue(define('user'), '005000000000001AAA', undefined)).toEqual({
      type: 'user',
      value: '005000000000001AAA',
    });
  });

  it('leaves out an empty value, a value of the wrong kind, and a field Gimble cannot convert', () => {
    expect(readValue(define('text'), null, undefined)).toBeUndefined();
    expect(readValue(define('text'), '', undefined)).toBeUndefined();
    expect(readValue(define('number'), 'twelve', undefined)).toBeUndefined();
    expect(readValue(define('boolean'), 'yes', undefined)).toBeUndefined();
    expect(readValue(define('unsupported'), { latitude: 1 }, undefined)).toBeUndefined();
    expect(readValue(define('money'), '12', undefined)).toBeUndefined();
    expect(readValue(define('multi_enum'), 3, undefined)).toBeUndefined();
    expect(readValue(define('reference'), 3, undefined)).toBeUndefined();
  });

  it('reads a reference to an object Gimble does not unify as an id alone', () => {
    expect(readValue(define('reference'), '01t000000000001AAA', undefined)).toEqual({
      type: 'reference',
      value: { id: '01t000000000001AAA' },
    });
  });
});

describe('writeValue', () => {
  it('writes numbers and amounts as JSON numbers', () => {
    expect(writeValue(CustomFieldChange.parse({ type: 'number', value: '12.5' }))).toEqual({ ok: true, value: 12.5 });
    expect(writeValue(CustomFieldChange.parse({ type: 'money', value: { amount: '1000.25' } }))).toEqual({
      ok: true,
      value: 1000.25,
    });
  });

  it('joins a multi-select with semicolons, and empties it for no options', () => {
    expect(writeValue(CustomFieldChange.parse({ type: 'multi_enum', value: ['Gold', 'Silver'] }))).toEqual({
      ok: true,
      value: 'Gold;Silver',
    });
    expect(writeValue(CustomFieldChange.parse({ type: 'multi_enum', value: [] }))).toEqual({ ok: true, value: null });
    expect(writeValue(CustomFieldChange.parse({ type: 'multi_enum', value: ['A;B'] }))).toMatchObject({ ok: false });
  });

  it('writes a reference as its id, and empties a field for clear and for empty text', () => {
    expect(writeValue(CustomFieldChange.parse({ type: 'reference', value: { id: '001000000000001AAA' } }))).toEqual({
      ok: true,
      value: '001000000000001AAA',
    });
    expect(writeValue(CustomFieldChange.parse({ type: 'clear' }))).toEqual({ ok: true, value: null });
    expect(writeValue(CustomFieldChange.parse({ type: 'text', value: '' }))).toEqual({ ok: true, value: null });
    expect(writeValue(CustomFieldChange.parse({ type: 'boolean', value: false }))).toEqual({ ok: true, value: false });
  });
});
