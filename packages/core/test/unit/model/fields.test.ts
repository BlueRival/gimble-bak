import { describe, expect, test } from 'vitest';
import { CustomFields, CustomFieldValue, CustomFieldWrite, FieldType } from '../../../src/model/fields.js';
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
