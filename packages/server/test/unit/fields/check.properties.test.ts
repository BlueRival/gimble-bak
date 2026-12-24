// Property tests (checklist E11) for the checks on custom field values an application or a connector passes in.
// The seed is fixed, so a run is the same every time.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkFieldsOnRead, checkFieldsOnWrite } from '../../../src/fields/check.js';
import { CustomFields, CustomFieldWrite, FieldDefinition } from '../../../src/model/fields.js';

const runs = { seed: 20261220, numRuns: 200 };

function define(type: string, rest: object = {}) {
  const base = { objectType: 'contact', key: 'f', label: 'F', type, custom: true, required: false, readOnly: false };
  return FieldDefinition.parse({ ...base, ...rest });
}

const messages = (refused: ReturnType<typeof checkFieldsOnWrite>) =>
  refused?.issues.map(({ message }) => message) ?? [];

describe('checkFieldsOnWrite', () => {
  it('refuses text only when it has more code points than the field holds', async () => {
    await fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 12 }), fc.integer({ min: 1, max: 12 }), (text, max) => {
        const refused = checkFieldsOnWrite(CustomFieldWrite.parse({ f: { type: 'text', value: text } }), [
          define('text', { maxLength: max }),
        ]);
        expect(refused === undefined).toBe(Array.from(text).length <= max);
      }),
      runs,
    );
  });

  it('refuses a number only when it has more digits after the point than the field holds', async () => {
    const digits = fc.string({ unit: fc.constantFrom('0', '1', '2', '3', '4', '5', '6', '7', '8', '9'), maxLength: 5 });
    await fc.assert(
      fc.property(fc.integer(), digits, fc.integer({ min: 0, max: 5 }), (whole, fraction, decimals) => {
        const value = fraction === '' ? String(whole) : `${String(whole)}.${fraction}`;
        const refused = checkFieldsOnWrite(CustomFieldWrite.parse({ f: { type: 'number', value } }), [
          define('number', { decimals }),
        ]);
        expect(refused === undefined).toBe(fraction.length <= decimals);
      }),
      runs,
    );
  });

  it('accepts an option only when the field has it and it is active', async () => {
    const keys = ['a', 'b', 'c', 'd'];
    const options = fc.array(fc.record({ key: fc.constantFrom(...keys), active: fc.boolean() }), { maxLength: 4 });
    await fc.assert(
      fc.property(options, fc.constantFrom(...keys), (given, key) => {
        const unique = [...new Map(given.map((option) => [option.key, option])).values()];
        const field = define('enum', { options: unique.map((option) => ({ ...option, label: option.key })) });
        const refused = checkFieldsOnWrite(CustomFieldWrite.parse({ f: { type: 'enum', value: key } }), [field]);
        expect(refused === undefined).toBe(unique.some((option) => option.key === key && option.active));
      }),
      runs,
    );
  });

  it('names every field it refuses, and only those, by its path', async () => {
    const key = fc.stringMatching(/^[a-z][a-z0-9_]{0,6}$/);
    await fc.assert(
      fc.property(fc.uniqueArray(key, { maxLength: 5 }), fc.uniqueArray(key, { maxLength: 5 }), (known, given) => {
        const definitions = known.map((k) => FieldDefinition.parse({ ...define('text'), key: k }));
        const changes = CustomFieldWrite.parse(Object.fromEntries(given.map((k) => [k, { type: 'text', value: 'x' }])));
        const refused = checkFieldsOnWrite(changes, definitions);
        const unknown = given.filter((k) => !known.includes(k)).map((k) => `customFields.${k}`);
        expect(refused?.issues.map(({ path }) => path) ?? []).toEqual(unknown);
        expect(messages(refused).every((m) => m === 'This record type has no field with this key.')).toBe(true);
      }),
      runs,
    );
  });
});

describe('checkFieldsOnRead', () => {
  it('reports a value only when its type is not the type of the field', async () => {
    const types = ['text', 'textarea', 'email', 'url', 'phone'];
    await fc.assert(
      fc.property(fc.constantFrom(...types), fc.constantFrom(...types), fc.string(), (held, defined, value) => {
        const fields = CustomFields.safeParse({ f: { type: held, value } });
        if (!fields.success) return;
        const issues = checkFieldsOnRead(fields.data, [define(defined)]);
        expect(issues.length).toBe(held === defined ? 0 : 1);
      }),
      runs,
    );
  });
});
