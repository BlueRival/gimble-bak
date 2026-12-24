import { describe, expect, test } from 'vitest';
import {
  CustomFields,
  CustomFieldValue,
  CustomFieldWrite,
  FieldDefinition,
  FieldType,
} from '../../../src/model/fields.js';
import { customFieldValues as values } from '../../samples/custom-field-values.js';

describe('CustomFieldValue', () => {
  test.each(values)('is the same after a round trip through JSON: $type', (value) => {
    const parsed = CustomFieldValue.parse(value);

    expect(CustomFieldValue.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(value);
  });

  test('has one variant for every field type except unsupported', () => {
    const variants = values.map((value) => value.type);

    expect([...variants, 'unsupported']).toEqual(FieldType.options);
  });

  test('refuses a number given as a float', () => {
    expect(CustomFieldValue.safeParse({ type: 'number', value: 12.5 }).success).toBe(false);
  });

  test('refuses a value of another type than it names', () => {
    expect(CustomFieldValue.safeParse({ type: 'date', value: '2026-12-13T07:10:00Z' }).success).toBe(false);
  });
});

describe('CustomFieldWrite', () => {
  test('can empty a field, which a record never holds', () => {
    const change = { tier: { type: 'clear' } };

    expect(CustomFieldWrite.parse(change)).toEqual(change);
    expect(CustomFields.safeParse(change).success).toBe(false);
  });
});

describe('FieldDefinition', () => {
  const base = { objectType: 'contact', key: 'f', label: 'F', custom: true, required: false, readOnly: false };
  const accepts = (type: string, limits: object) => FieldDefinition.safeParse({ ...base, type, ...limits }).success;

  test('takes a length only on text types and decimals only on number types', () => {
    expect(['text', 'textarea', 'email', 'phone', 'url'].map((type) => accepts(type, { maxLength: 80 }))).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(['number', 'percent', 'money'].map((type) => accepts(type, { decimals: 2 }))).toEqual([true, true, true]);
    expect([accepts('number', { maxLength: 80 }), accepts('text', { decimals: 2 })]).toEqual([false, false]);
  });

  test('refuses a length below one and negative decimals', () => {
    expect([accepts('text', { maxLength: 0 }), accepts('number', { decimals: -1 })]).toEqual([false, false]);
    expect(accepts('number', { decimals: 0 })).toBe(true);
  });
});
