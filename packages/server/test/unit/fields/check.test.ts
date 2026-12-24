import { describe, expect, test } from 'vitest';
import { checkFieldsOnRead, checkFieldsOnWrite } from '../../../src/fields/check.js';
import { CustomFields, CustomFieldWrite, FieldDefinition } from '../../../src/model/fields.js';
import { customFieldValues } from '../../samples/custom-field-values.js';

const options = [
  { key: 'tier_1', label: 'Tier 1', active: true },
  { key: 'a', label: 'A', active: true },
  { key: 'b', label: 'B', active: true },
  { key: 'old', label: 'Old', active: false },
];

function define(key: string, type: string, rest: object = {}) {
  const base = { objectType: 'contact', key, label: key, type, custom: true, required: false, readOnly: false };
  return FieldDefinition.parse({ ...base, ...rest });
}

function defineForValue(type: string) {
  return define('f', type, { options, referenceTo: ['company'] });
}

const onRead = (fields: object, definitions: readonly FieldDefinition[]) =>
  checkFieldsOnRead(CustomFields.parse(fields), definitions);
const onWrite = (fields: object, definitions: readonly FieldDefinition[]) =>
  checkFieldsOnWrite(CustomFieldWrite.parse(fields), definitions);

describe('values and their definitions', () => {
  test.each(customFieldValues)('a $type value passes only against a field of its own type', (value) => {
    const types = customFieldValues.map((other) => other.type);

    expect(types.filter((type) => onRead({ f: value }, [defineForValue(type)]).length === 0)).toEqual([value.type]);
    expect(types.filter((type) => onWrite({ f: value }, [defineForValue(type)]) === undefined)).toEqual([value.type]);
  });

  test('an inactive option passes on read and fails on write', () => {
    const definitions = [define('tier', 'enum', { options }), define('tags', 'multi_enum', { options })];
    const fields = { tier: { type: 'enum', value: 'old' }, tags: { type: 'multi_enum', value: ['a', 'old'] } };

    expect(onRead(fields, definitions)).toEqual([]);
    expect(onWrite(fields, definitions)).toEqual({
      code: 'validation_failed',
      issues: [
        { path: 'customFields.tier', message: 'Use the key of an active option of this field.' },
        { path: 'customFields.tags', message: 'Use the key of an active option of this field.' },
      ],
    });
  });

  test('an unknown option fails on read and on write', () => {
    const definitions = [define('tier', 'enum', { options })];
    const fields = { tier: { type: 'enum', value: 'Tier 1' } };

    expect(onRead(fields, definitions)).toEqual([
      { path: 'customFields.tier', message: 'This field has no such option.' },
    ]);
    expect(onWrite(fields, definitions)?.code).toBe('validation_failed');
  });

  test('a reference may name only the record types its field points at', () => {
    const definitions = [define('parent', 'reference', { referenceTo: ['company'] }), define('other', 'reference')];
    const to = (objectType: string) => ({ type: 'reference', value: { objectType, id: '1' } });
    const toAnything = { type: 'reference', value: { id: '1' } };

    expect(onRead({ parent: to('company'), other: toAnything }, definitions)).toEqual([]);
    expect(onWrite({ parent: to('deal'), other: to('company') }, definitions)?.issues).toEqual([
      { path: 'customFields.parent', message: 'This field cannot point at a record of type deal.' },
      { path: 'customFields.other', message: 'This field cannot point at a record of type company.' },
    ]);
  });
});

describe('limits of a field', () => {
  const definitions = [
    define('name', 'text', { maxLength: 3 }),
    define('count', 'number', { decimals: 0 }),
    define('price', 'money', { decimals: 2 }),
    define('share', 'percent', { decimals: 1 }),
  ];

  test('a write within every limit passes, and a letter outside ASCII counts once', () => {
    const fields = {
      name: { type: 'text', value: 'a\u00e9\u{1F600}' },
      count: { type: 'number', value: '-12' },
      price: { type: 'money', value: { amount: '9.50' } },
      share: { type: 'percent', value: '12.5' },
    };

    expect(onWrite(fields, definitions)).toBeUndefined();
  });

  test('a write past a limit names every field that is past its limit', () => {
    const fields = {
      name: { type: 'text', value: 'abcd' },
      count: { type: 'number', value: '1.5' },
      price: { type: 'money', value: { amount: '9.505' } },
      share: { type: 'percent', value: '12.5' },
    };

    expect(onWrite(fields, definitions)).toEqual({
      code: 'validation_failed',
      issues: [
        { path: 'customFields.name', message: 'This field holds at most 3 characters.' },
        { path: 'customFields.count', message: 'This field holds a whole number.' },
        { path: 'customFields.price', message: 'This field holds at most 2 digits after the decimal point.' },
      ],
    });
  });

  test('a record read from the CRM is not refused for a limit', () => {
    expect(
      onRead({ name: { type: 'text', value: 'abcd' }, count: { type: 'number', value: '1.5' } }, definitions),
    ).toEqual([]);
  });
});

describe('fields that cannot be used', () => {
  const text = { type: 'text', value: 'x' };

  test('an unknown key fails on read and on write', () => {
    const issues = [{ path: 'customFields.nope', message: 'This record type has no field with this key.' }];

    expect(onRead({ nope: text }, [])).toEqual(issues);
    expect(onWrite({ nope: text }, [])).toEqual({ code: 'validation_failed', issues });
  });

  test('a read-only field can be read, but not set or cleared', () => {
    const definitions = [define('score', 'text', { readOnly: true })];
    const issues = [{ path: 'customFields.score', message: 'This field is read-only.' }];

    expect(onRead({ score: text }, definitions)).toEqual([]);
    expect(onWrite({ score: text }, definitions)).toEqual({ code: 'validation_failed', issues });
    expect(onWrite({ score: { type: 'clear' } }, definitions)).toEqual({ code: 'validation_failed', issues });
  });

  test('a field behind a unified field is not also a custom field', () => {
    const definitions = [define('close', 'date', { custom: false, unifiedField: 'closeDate' })];
    const fields = { close: { type: 'date', value: '2026-12-13' } };
    const issues = [{ path: 'customFields.close', message: 'Use closeDate of the record in place of this field.' }];

    expect(onRead(fields, definitions)).toEqual(issues);
    expect(onWrite(fields, definitions)).toEqual({ code: 'validation_failed', issues });
  });

  test('a write to a field of type unsupported is unsupported, and every issue is listed', () => {
    const definitions = [define('place', 'unsupported')];

    expect(onWrite({ nope: text, place: { type: 'clear' } }, definitions)).toEqual({
      code: 'unsupported',
      issues: [
        { path: 'customFields.nope', message: 'This record type has no field with this key.' },
        { path: 'customFields.place', message: 'Gimble cannot write fields of this type.' },
      ],
    });
  });

  test('a field that can be written can be cleared', () => {
    expect(onWrite({ tier: { type: 'clear' } }, [define('tier', 'enum', { options })])).toBeUndefined();
  });
});
