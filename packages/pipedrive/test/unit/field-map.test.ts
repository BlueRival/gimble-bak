import { describe, expect, it } from 'vitest';
import { definitionOf } from '../../src/map/fields.js';
import { companyUnified } from '../../src/map/company.js';
import { VendorField } from '../../src/vendor/field.js';

const vendor = (field: object) =>
  VendorField.parse({ options: null, is_custom_field: true, is_optional_response_field: false, ...field });
const define = (field: object) => definitionOf('company', vendor(field), companyUnified);
const custom = (field_type: string) => define({ field_code: 'a'.repeat(40), field_name: 'Custom', field_type });

describe('definitionOf', () => {
  it('maps each type of the type table', () => {
    const types = Object.fromEntries(
      [
        'varchar',
        'varchar_auto',
        'text',
        'double',
        'monetary',
        'enum',
        'set',
        'date',
        'phone',
        'user',
        'org',
        'people',
      ].map((type) => [type, custom(type).type]),
    );
    expect(types).toEqual({
      varchar: 'text',
      varchar_auto: 'text',
      text: 'textarea',
      double: 'number',
      monetary: 'money',
      enum: 'enum',
      set: 'multi_enum',
      date: 'date',
      phone: 'phone',
      user: 'user',
      org: 'reference',
      people: 'reference',
    });
  });

  it('marks time, ranges and address unsupported', () => {
    expect(['time', 'timerange', 'daterange', 'address'].map((type) => custom(type).type)).toEqual([
      'unsupported',
      'unsupported',
      'unsupported',
      'unsupported',
    ]);
  });

  it('gives the lengths the docs state and the objects a reference points at', () => {
    expect(custom('varchar').maxLength).toBe(255);
    expect(custom('text').maxLength).toBe(65535);
    expect(custom('org').referenceTo).toEqual(['company']);
    expect(custom('people').referenceTo).toEqual(['contact']);
  });

  it('keeps option ids as keys', () => {
    const field = define({
      field_code: 'b'.repeat(40),
      field_name: 'Tier',
      field_type: 'set',
      options: [
        { id: 1, label: 'Gold' },
        { id: 'x', label: 'Silver' },
      ],
    });
    expect(field.options).toEqual([
      { key: '1', label: 'Gold', active: true },
      { key: 'x', label: 'Silver', active: true },
    ]);
  });

  it('names the unified field of a standard field, and makes other standard fields read only', () => {
    const name = define({ field_code: 'name', field_name: 'Name', field_type: 'varchar', is_custom_field: false });
    expect(name).toMatchObject({ unifiedField: 'name', custom: false, readOnly: false });
    const linkedin = define({
      field_code: 'linkedin',
      field_name: 'LinkedIn',
      field_type: 'varchar',
      is_custom_field: false,
    });
    expect(linkedin).toMatchObject({ custom: false, readOnly: true });
    expect(linkedin).not.toHaveProperty('unifiedField');
  });
});
