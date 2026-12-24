import { CurrencyCode, CustomFieldChange, FieldDefinition } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { readValue, writeValue } from '../../src/map/values.js';

const owner = FieldDefinition.parse({
  objectType: 'company',
  key: 'account_manager',
  label: 'Account manager',
  type: 'reference',
  referenceTo: ['user'],
  custom: true,
  required: false,
  readOnly: false,
});
const usd = CurrencyCode.parse('USD');
const change = (value: object) => CustomFieldChange.parse(value);

describe('readValue', () => {
  it('reads an owner id as a reference', () => {
    expect(readValue(owner, '77', usd)).toEqual({ type: 'reference', value: { id: '77' } });
  });
});

describe('writeValue', () => {
  it('writes a reference as its id', () => {
    expect(writeValue(change({ type: 'reference', value: { id: '77' } }), usd)).toEqual({ ok: true, text: '77' });
  });

  it('writes an amount in the account currency, and refuses one in another currency', () => {
    const amount = (currency: string) => change({ type: 'money', value: { amount: '5.10', currency } });
    expect(writeValue(amount('USD'), usd)).toEqual({ ok: true, text: '5.10' });
    expect(writeValue(amount('EUR'), usd)).toMatchObject({ ok: false });
  });
});
