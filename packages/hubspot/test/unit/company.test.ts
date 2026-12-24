import { CompanyUpdate, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { companyOf, companyProperties } from '../../src/map/company.js';

const definition = (key: string, type: FieldDefinition['type'], extra: object = {}) =>
  FieldDefinition.parse({
    objectType: 'company',
    key,
    label: key,
    type,
    custom: true,
    required: false,
    readOnly: false,
    ...extra,
  });

const definitions = [
  definition('tier', 'enum', { options: [{ key: 'gold', label: 'Gold', active: true }] }),
  definition('tags', 'multi_enum', {
    options: [
      { key: 'a', label: 'A', active: true },
      { key: 'b', label: 'B', active: true },
    ],
  }),
  definition('vip', 'boolean'),
  definition('budget', 'money'),
  definition('renewal', 'date'),
  definition('name', 'text', { custom: false, unifiedField: 'name' }),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };
const write = (changes: object) => CompanyUpdate.parse(changes);

const record = (properties: Record<string, string | null>) => ({
  id: '12',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});

describe('companyOf', () => {
  it('maps the standard properties to the unified company', () => {
    const company = companyOf(
      record({
        name: 'Example Ltd',
        domain: 'WWW.Example.com',
        numberofemployees: '25',
        annualrevenue: '1000.50',
        hubspot_owner_id: '77',
        hs_parent_company_id: '9',
      }),
      view,
    );
    expect(company).toMatchObject({
      id: '12',
      name: 'Example Ltd',
      domain: 'example.com',
      employeeCount: 25,
      annualRevenue: { amount: '1000.50', currency: 'USD' },
      ownerId: '77',
      parentCompanyId: '9',
      createdAt: '2026-01-02T03:04:05.000Z',
      status: 'active',
      emails: [],
    });
  });

  it('falls back to the domain, then the id, when the name is empty', () => {
    expect(companyOf(record({ name: '', domain: 'example.com' }), view).name).toBe('example.com');
    expect(companyOf(record({ name: null }), view).name).toBe('12');
  });

  it('leaves out an employee count that is not a whole number', () => {
    expect(companyOf(record({ name: 'A', numberofemployees: '2.5' }), view)).not.toHaveProperty('employeeCount');
  });

  it('reads the phone and the address', () => {
    const company = companyOf(
      record({ name: 'A', phone: '+1 555 0100', address: '1 Main St', city: 'Springfield', hs_country_code: 'US' }),
      view,
    );
    expect(company.phones).toEqual([{ number: '+1 555 0100', kind: 'work', primary: true }]);
    expect(company.addresses).toEqual([{ kind: 'other', line1: '1 Main St', city: 'Springfield', countryCode: 'US' }]);
  });

  it('reads an address that has no country code', () => {
    const company = companyOf(record({ name: 'A', city: 'Springfield', country: 'Nowhere' }), view);
    expect(company.addresses).toEqual([{ kind: 'other', city: 'Springfield', country: 'Nowhere' }]);
  });

  it('has no phone or address when the properties are empty', () => {
    const company = companyOf(record({ name: 'A', phone: '', city: null }), view);
    expect(company.phones).toEqual([]);
    expect(company.addresses).toEqual([]);
  });

  it('converts custom properties by their definition and skips what does not parse', () => {
    const company = companyOf(
      record({ name: 'A', tier: 'gold', tags: 'a;b', vip: 'true', budget: '5', renewal: 'soon', unknown: 'x' }),
      view,
    );
    expect(company.customFields).toEqual({
      tier: { type: 'enum', value: 'gold' },
      tags: { type: 'multi_enum', value: ['a', 'b'] },
      vip: { type: 'boolean', value: true },
      budget: { type: 'money', value: { amount: '5', currency: 'USD' } },
    });
  });
});

describe('companyProperties', () => {
  it('maps a create to HubSpot properties, replacing every part of the address', () => {
    const sent = companyProperties(
      write({
        name: 'Example Ltd',
        employeeCount: 3,
        annualRevenue: { amount: '10', currency: 'USD' },
        phones: [{ number: '555', kind: 'work', primary: true }],
        addresses: [{ kind: 'billing', line1: '1 Main St', postalCode: '12345', countryCode: 'US' }],
        customFields: { tags: { type: 'multi_enum', value: ['a', 'b'] }, vip: { type: 'clear' } },
      }),
      view,
    );
    expect(sent).toEqual({
      ok: true,
      value: {
        name: 'Example Ltd',
        numberofemployees: '3',
        annualrevenue: '10',
        phone: '555',
        address: '1 Main St',
        address2: '',
        city: '',
        state: '',
        zip: '12345',
        country: '',
        hs_country_code: 'US',
        tags: 'a;b',
        vip: '',
      },
    });
  });

  it('empties the phone and the address when the lists are empty', () => {
    expect(companyProperties(write({ phones: [], addresses: [] }), view)).toEqual({
      ok: true,
      value: { phone: '', address: '', address2: '', city: '', state: '', zip: '', country: '', hs_country_code: '' },
    });
  });

  it('empties the properties behind the fields an update clears', () => {
    expect(companyProperties(write({}), view, ['domain', 'employeeCount'])).toEqual({
      ok: true,
      value: { domain: '', numberofemployees: '' },
    });
  });

  it('refuses an amount in another currency than the account currency', () => {
    const sent = companyProperties(write({ annualRevenue: { amount: '10', currency: 'EUR' } }), view);
    expect(sent).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });

  it('refuses more than one phone or address', () => {
    const phones = [
      { number: '1', kind: 'work' as const, primary: true },
      { number: '2', kind: 'mobile' as const, primary: false },
    ];
    expect(companyProperties(write({ phones }), view)).toMatchObject({
      ok: false,
      error: { code: 'validation_failed' },
    });
  });
});
