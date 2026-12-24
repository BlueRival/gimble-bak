import { CompanyUpdate, CurrencyCode, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { accountSent, companyOf } from '../../src/map/company.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'company',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

/** The fields of an org with country codes and custom fields. */
const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Name', 'text', { unifiedField: 'name' }),
  define('Website', 'url', { unifiedField: 'website' }),
  define('Phone', 'phone', { unifiedField: 'phones' }),
  define('Fax', 'phone', { unifiedField: 'phones' }),
  define('AnnualRevenue', 'money', { unifiedField: 'annualRevenue' }),
  define('NumberOfEmployees', 'number', { unifiedField: 'employeeCount' }),
  ...['Street', 'City', 'State', 'PostalCode', 'Country', 'CountryCode'].flatMap((part) => [
    define(`Billing${part}`, 'text', { unifiedField: 'addresses' }),
    define(`Shipping${part}`, 'text', { unifiedField: 'addresses' }),
  ]),
  define('Rating', 'enum', { options: [{ key: 'Hot', label: 'Hot', active: true }] }),
  define('Tier__c', 'multi_enum', { custom: true }),
  define('Budget__c', 'money', { custom: true }),
];
const usd = TenantSettings.parse({ defaultCurrency: 'USD' });
const view = { definitions, settings: usd };

const account = SObject.parse({
  attributes: { type: 'Account', url: '/services/data/v67.0/sobjects/Account/001000000000001AAA' },
  Id: '001000000000001AAA',
  Name: 'Example Ltd',
  Website: 'https://www.Example.com/about',
  Phone: '(555) 010-0100',
  Fax: '(555) 010-0101',
  AnnualRevenue: 1500000,
  NumberOfEmployees: 120,
  BillingStreet: '1 Main Street\nSuite 4',
  BillingCity: 'Springfield',
  BillingCountry: 'United States',
  BillingCountryCode: 'US',
  ShippingStreet: null,
  ShippingCity: null,
  Rating: 'Hot',
  Tier__c: 'Gold;Silver',
  Budget__c: 2000,
  CreatedDate: '2026-01-02T03:04:05.000+0000',
  SystemModstamp: '2026-02-03T04:05:06.000+0000',
});

describe('companyOf', () => {
  it('maps an account, with the domain from the website and the street split into lines', () => {
    expect(companyOf(account, view)).toEqual({
      id: '001000000000001AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      name: 'Example Ltd',
      website: 'https://www.Example.com/about',
      domain: 'example.com',
      employeeCount: 120,
      annualRevenue: { amount: '1500000', currency: 'USD' },
      emails: [],
      phones: [
        { number: '(555) 010-0100', kind: 'work', primary: true },
        { number: '(555) 010-0101', kind: 'fax', primary: false },
      ],
      addresses: [
        {
          kind: 'billing',
          line1: '1 Main Street',
          line2: 'Suite 4',
          city: 'Springfield',
          country: 'United States',
          countryCode: 'US',
        },
      ],
      status: 'active',
      customFields: {
        Rating: { type: 'enum', value: 'Hot' },
        Tier__c: { type: 'multi_enum', value: ['Gold', 'Silver'] },
        Budget__c: { type: 'money', value: { amount: '2000', currency: 'USD' } },
      },
    });
  });

  it('reads amounts in the currency of the record when the org has more than one', () => {
    const euros = SObject.parse({ ...account, CurrencyIsoCode: 'EUR' });
    const got = companyOf(euros, { definitions: [...definitions, define('CurrencyIsoCode', 'enum')], settings: usd });
    expect(got.annualRevenue).toEqual({ amount: '1500000', currency: 'EUR' });
    expect(got).toMatchObject({
      customFields: { Budget__c: { type: 'money', value: { amount: '2000', currency: 'EUR' } } },
    });
  });

  it('names an account with no name by its id, and leaves out what it does not hold', () => {
    const bare = companyOf(SObject.parse({ Id: '001000000000002AAA', Name: '' }), view);
    expect(bare).toEqual({
      id: '001000000000002AAA',
      name: '001000000000002AAA',
      emails: [],
      phones: [],
      addresses: [],
      status: 'active',
      customFields: {},
    });
  });
});

const sent = (changes: object, clear: readonly string[] = [], given = view) =>
  accountSent(CompanyUpdate.parse(changes), given, clear);

describe('accountSent', () => {
  it('sends the fields of the changes, with the lines of an address joined into the street', () => {
    const got = sent({
      name: 'Example Ltd',
      employeeCount: 80,
      annualRevenue: { amount: '99.5', currency: 'USD' },
      addresses: [{ kind: 'shipping', line1: '2 Side Road', line2: 'Unit 9', city: 'Shelbyville', countryCode: 'US' }],
      customFields: { Tier__c: { type: 'multi_enum', value: ['Gold'] } },
    });
    expect(got).toEqual({
      ok: true,
      value: {
        Name: 'Example Ltd',
        NumberOfEmployees: 80,
        AnnualRevenue: 99.5,
        BillingStreet: null,
        BillingCity: null,
        BillingState: null,
        BillingPostalCode: null,
        BillingCountry: null,
        BillingCountryCode: null,
        ShippingStreet: '2 Side Road\nUnit 9',
        ShippingCity: 'Shelbyville',
        ShippingState: null,
        ShippingPostalCode: null,
        ShippingCountry: null,
        ShippingCountryCode: 'US',
        Tier__c: 'Gold',
      },
    });
  });

  it('sends a work number as the phone and a fax number as the fax, and refuses any other kind', () => {
    const phones = [{ number: '555 0100', kind: 'work', primary: true }];
    expect(sent({ phones })).toEqual({ ok: true, value: { Phone: '555 0100', Fax: null } });
    const mobile = sent({ phones: [{ number: '555 0102', kind: 'mobile', primary: true }] });
    expect(mobile).toMatchObject({
      ok: false,
      error: { code: 'validation_failed', issues: [{ path: 'phones' }] },
    });
  });

  it('sets the currency of the account with its amounts when the org has several currencies', () => {
    const multi = { definitions: [...definitions, define('CurrencyIsoCode', 'enum')], settings: usd };
    const got = sent({ annualRevenue: { amount: '7', currency: 'EUR' } }, [], multi);
    expect(got).toEqual({ ok: true, value: { AnnualRevenue: 7, CurrencyIsoCode: 'EUR' } });
  });

  it('refuses an amount in a currency other than that of the org, and a second address of one kind', () => {
    const euros = sent({ annualRevenue: { amount: '1', currency: CurrencyCode.parse('EUR') } });
    expect(euros).toMatchObject({ ok: false, error: { issues: [{ path: 'annualRevenue' }] } });
    const custom = sent({ customFields: { Budget__c: { type: 'money', value: { amount: '1', currency: 'EUR' } } } });
    expect(custom).toMatchObject({ ok: false, error: { issues: [{ path: 'customFields.Budget__c' }] } });
    const twice = sent({
      addresses: [
        { kind: 'billing', city: 'A' },
        { kind: 'billing', city: 'B' },
      ],
    });
    expect(twice).toMatchObject({ ok: false, error: { issues: [{ path: 'addresses' }] } });
  });

  it('refuses a value for a field this org does not have, such as a country code without the picklists', () => {
    const plain = { definitions: definitions.filter(({ key }) => !key.endsWith('CountryCode')), settings: usd };
    const got = sent({ addresses: [{ kind: 'billing', countryCode: 'US' }] }, [], plain);
    expect(got).toMatchObject({ ok: false, error: { issues: [{ path: 'addresses' }] } });
    const custom = sent({ customFields: { Gone__c: { type: 'text', value: 'x' } } });
    expect(custom).toMatchObject({ ok: false, error: { issues: [{ path: 'customFields.Gone__c' }] } });
  });

  it('empties the fields behind each unified field to clear, of those this org has', () => {
    const plain = { definitions: definitions.filter(({ key }) => !key.endsWith('CountryCode')), settings: usd };
    expect(sent({}, ['website', 'phones'], plain)).toEqual({
      ok: true,
      value: { Website: null, Phone: null, Fax: null },
    });
  });
});
