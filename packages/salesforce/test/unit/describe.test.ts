import { describe, expect, it } from 'vitest';
import { fields } from '../../src/fields.js';
import { definitionOf } from '../../src/map/fields.js';
import { callContext, fakeHttp, instanceUrl } from './http.js';

/** A field as describe returns it, with the properties a test does not name at their usual values. */
const field = (given: object) => ({
  name: 'Tier__c',
  label: 'Tier',
  type: 'string',
  custom: true,
  nillable: true,
  createable: true,
  updateable: true,
  defaultedOnCreate: false,
  length: 0,
  scale: 0,
  referenceTo: [],
  picklistValues: [],
  inlineHelpText: null,
  ...given,
});

describe('definitionOf', () => {
  it('maps every Salesforce type to a field type, and a type Gimble cannot convert to unsupported', () => {
    const types = {
      string: 'text',
      textarea: 'textarea',
      int: 'number',
      double: 'number',
      long: 'number',
      percent: 'percent',
      currency: 'money',
      boolean: 'boolean',
      date: 'date',
      datetime: 'datetime',
      picklist: 'enum',
      multipicklist: 'multi_enum',
      combobox: 'text',
      email: 'email',
      phone: 'phone',
      url: 'url',
      id: 'text',
      address: 'unsupported',
      location: 'unsupported',
      base64: 'unsupported',
      anyType: 'unsupported',
      time: 'unsupported',
    };
    const got = Object.keys(types).map((type) => definitionOf('company', field({ type }), {}).type);
    expect(got).toEqual(Object.values(types));
  });

  it('gives a text field its length only below 255, as describe gives 255 for every longer field', () => {
    expect(definitionOf('company', field({ length: 40 }), {}).maxLength).toBe(40);
    expect(definitionOf('company', field({ type: 'textarea', length: 255 }), {})).not.toHaveProperty('maxLength');
    expect(definitionOf('company', field({ type: 'textarea', length: 0 }), {})).not.toHaveProperty('maxLength');
  });

  it('gives a number field its scale as decimals, and a text field none', () => {
    expect(definitionOf('company', field({ type: 'currency', scale: 2 }), {}).decimals).toBe(2);
    expect(definitionOf('company', field({ type: 'int', scale: 0 }), {}).decimals).toBe(0);
    expect(definitionOf('company', field({ scale: 3 }), {})).not.toHaveProperty('decimals');
  });

  it('lists picklist values as options in their order, inactive ones included', () => {
    const values = [
      { value: 'Gold', label: 'Gold tier', active: true, defaultValue: false },
      { value: 'Tin', label: 'Tin', active: false, defaultValue: false },
    ];
    const got = definitionOf('company', field({ type: 'multipicklist', picklistValues: values }), {});
    expect(got.options).toEqual([
      { key: 'Gold', label: 'Gold tier', active: true, order: 0 },
      { key: 'Tin', label: 'Tin', active: false, order: 1 },
    ]);
  });

  it('makes a reference to users a user field, and keeps only the unified targets of other references', () => {
    expect(definitionOf('company', field({ type: 'reference', referenceTo: ['User'] }), {}).type).toBe('user');
    const several = definitionOf('company', field({ type: 'reference', referenceTo: ['Account', 'Asset'] }), {});
    expect(several).toMatchObject({ type: 'reference', referenceTo: ['company'] });
    const none = definitionOf('company', field({ type: 'reference', referenceTo: ['Asset'] }), {});
    expect(none).not.toHaveProperty('referenceTo');
  });

  it('requires a field only when a create must set it, and makes one no write can set read only', () => {
    expect(definitionOf('company', field({ nillable: false }), {}).required).toBe(true);
    expect(definitionOf('company', field({ nillable: false, defaultedOnCreate: true }), {}).required).toBe(false);
    expect(definitionOf('company', field({ nillable: false, createable: false }), {}).required).toBe(false);
    expect(definitionOf('company', field({ createable: false, updateable: false }), {}).readOnly).toBe(true);
    expect(definitionOf('company', field({ updateable: false }), {}).readOnly).toBe(false);
    expect(definitionOf('company', field({ createable: false }), {}).readOnly).toBe(false);
  });

  it('names the unified field a standard field backs, and gives the help text as the description', () => {
    const got = definitionOf('company', field({ name: 'Website', custom: false, inlineHelpText: 'Home page' }), {
      Website: 'website',
    });
    expect(got).toMatchObject({ key: 'Website', custom: false, unifiedField: 'website', description: 'Home page' });
  });
});

describe('fields.list', () => {
  it('describes accounts for the company fields, in one page', async () => {
    const { http, sent } = fakeHttp([{ name: 'Account', fields: [field({ name: 'Website', custom: false })] }]);
    const got = await fields.list(callContext(http), 'company', undefined);
    expect(sent[0]).toMatchObject({
      method: 'GET',
      url: `${instanceUrl}/services/data/v67.0/sobjects/Account/describe`,
      operation: 'fields.company',
    });
    expect(got).toMatchObject({ ok: true, value: { items: [{ key: 'Website', unifiedField: 'website' }] } });
    expect(got.ok && got.value).not.toHaveProperty('nextCursor');
  });
});
