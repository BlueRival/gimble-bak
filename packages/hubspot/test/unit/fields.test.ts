import { describe, expect, it } from 'vitest';
import { definitionOf, fieldType, settingsOf } from '../../src/map/fields.js';
import type { Property } from '../../src/vendor/property.js';

const base: Property = { name: 'p', label: 'P', type: 'string', fieldType: 'text', description: '', options: [] };
const typeOf = (changes: Partial<Property>) => fieldType({ ...base, ...changes });

describe('fieldType', () => {
  it('reads text hints before the field type', () => {
    expect(typeOf({ textDisplayHint: 'email' })).toBe('email');
    expect(typeOf({ textDisplayHint: 'domain_name' })).toBe('url');
    expect(typeOf({ fieldType: 'phonenumber' })).toBe('phone');
    expect(typeOf({ fieldType: 'html' })).toBe('textarea');
    expect(typeOf({ fieldType: 'file' })).toBe('unsupported');
  });

  it('maps option lists by how they are picked', () => {
    const options = [{ value: 'a', label: 'A', hidden: false }];
    expect(typeOf({ type: 'enumeration', fieldType: 'select', options })).toBe('enum');
    expect(typeOf({ type: 'enumeration', fieldType: 'checkbox', options })).toBe('multi_enum');
    expect(typeOf({ type: 'enumeration', fieldType: 'booleancheckbox' })).toBe('boolean');
  });

  it('maps owners to users and refuses options kept elsewhere', () => {
    expect(
      typeOf({ type: 'enumeration', fieldType: 'select', referencedObjectType: 'OWNER', externalOptions: true }),
    ).toBe('user');
    expect(typeOf({ type: 'enumeration', fieldType: 'select', externalOptions: true })).toBe('unsupported');
  });

  it('does not support a list without options, whose values HubSpot fills with ids or addresses', () => {
    expect(typeOf({ name: 'hs_all_contact_vids', type: 'enumeration', fieldType: 'select' })).toBe('unsupported');
    expect(typeOf({ type: 'enumeration', fieldType: 'checkbox' })).toBe('unsupported');
  });

  it('maps currency numbers to money and keeps percentages as numbers', () => {
    expect(typeOf({ type: 'number', fieldType: 'number', showCurrencySymbol: true })).toBe('money');
    expect(typeOf({ type: 'number', fieldType: 'number', numberDisplayHint: 'currency' })).toBe('money');
    expect(typeOf({ type: 'number', fieldType: 'number', numberDisplayHint: 'percentage' })).toBe('number');
  });

  it('maps the remaining types', () => {
    expect(typeOf({ type: 'bool', fieldType: 'booleancheckbox' })).toBe('boolean');
    expect(typeOf({ type: 'date', fieldType: 'date' })).toBe('date');
    expect(typeOf({ type: 'datetime', fieldType: 'date' })).toBe('datetime');
    expect(typeOf({ type: 'json' })).toBe('unsupported');
  });
});

describe('definitionOf', () => {
  it('maps a custom option list with hidden options', () => {
    const property: Property = {
      ...base,
      name: 'tier',
      label: 'Tier',
      type: 'enumeration',
      fieldType: 'select',
      description: 'How big',
      options: [
        { value: 'a', label: 'A', hidden: false, displayOrder: 0 },
        { value: 'b', label: 'B', hidden: true, displayOrder: -1 },
      ],
    };
    expect(definitionOf('company', property, {})).toEqual({
      objectType: 'company',
      key: 'tier',
      label: 'Tier',
      type: 'enum',
      custom: true,
      required: false,
      readOnly: false,
      description: 'How big',
      options: [
        { key: 'a', label: 'A', active: true, order: 0 },
        { key: 'b', label: 'B', active: false },
      ],
    });
  });

  it('marks standard, unified and read-only properties', () => {
    const property: Property = {
      ...base,
      name: 'createdate',
      type: 'datetime',
      hubspotDefined: true,
      modificationMetadata: { readOnlyValue: true },
    };
    expect(definitionOf('company', property, { createdate: 'createdAt' })).toMatchObject({
      custom: false,
      readOnly: true,
      unifiedField: 'createdAt',
    });
    expect(definitionOf('company', { ...base, calculated: true }, {}).readOnly).toBe(true);
  });
});

describe('settingsOf', () => {
  it('reads the currency, other currencies and time zone', () => {
    const account = { portalId: 1, companyCurrency: 'EUR', additionalCurrencies: ['USD'], timeZone: 'Europe/Paris' };
    expect(settingsOf(account)).toEqual({ defaultCurrency: 'EUR', multiCurrency: true, timeZone: 'Europe/Paris' });
  });

  it('leaves out what the account does not say', () => {
    expect(settingsOf({ portalId: 1, companyCurrency: 'not a code' })).toEqual({});
  });
});
