import { ContactUpdate, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { contactOf, contactSent } from '../../src/map/contact.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'contact',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

const phoneKeys = ['Phone', 'MobilePhone', 'HomePhone', 'OtherPhone', 'Fax'];
const addressParts = ['Street', 'City', 'State', 'PostalCode', 'Country', 'CountryCode'];

/** The fields of an org with country codes and a custom field. */
const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Name', 'text', { unifiedField: 'name', readOnly: true }),
  define('FirstName', 'text', { unifiedField: 'firstName' }),
  define('LastName', 'text', { unifiedField: 'lastName' }),
  define('Title', 'text', { unifiedField: 'title' }),
  define('AccountId', 'reference', { unifiedField: 'companyId' }),
  define('OwnerId', 'user', { unifiedField: 'ownerId' }),
  define('Birthdate', 'date', { unifiedField: 'birthday' }),
  define('Email', 'email', { unifiedField: 'emails' }),
  ...phoneKeys.map((key) => define(key, 'phone', { unifiedField: 'phones' })),
  ...addressParts.flatMap((part) => [
    define(`Mailing${part}`, 'text', { unifiedField: 'addresses' }),
    define(`Other${part}`, 'text', { unifiedField: 'addresses' }),
  ]),
  define('Department', 'text'),
  define('Shoe_Size__c', 'number', { custom: true }),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };

const contact = SObject.parse({
  attributes: { type: 'Contact', url: '/services/data/v67.0/sobjects/Contact/003000000000001AAA' },
  Id: '003000000000001AAA',
  Name: 'Ada Example',
  FirstName: 'Ada',
  LastName: 'Example',
  Title: 'Buyer',
  AccountId: '001000000000001AAA',
  OwnerId: '005000000000001AAA',
  Birthdate: '1990-04-05',
  Email: 'ada@example.com',
  Phone: '(555) 010-0100',
  MobilePhone: '(555) 010-0102',
  HomePhone: null,
  OtherPhone: '(555) 010-0103',
  Fax: null,
  MailingStreet: '1 Main Street',
  MailingCity: 'Springfield',
  MailingCountryCode: 'US',
  OtherStreet: null,
  Department: 'Purchasing',
  Shoe_Size__c: 9.5,
  CreatedDate: '2026-01-02T03:04:05.000+0000',
  SystemModstamp: '2026-02-03T04:05:06.000+0000',
});

describe('contactOf', () => {
  it('maps a contact, with the work number as the primary phone and the account as the company', () => {
    expect(contactOf(contact, view)).toEqual({
      id: '003000000000001AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      name: 'Ada Example',
      firstName: 'Ada',
      lastName: 'Example',
      title: 'Buyer',
      companyId: '001000000000001AAA',
      ownerId: '005000000000001AAA',
      birthday: '1990-04-05',
      emails: [{ address: 'ada@example.com', kind: 'other', primary: true }],
      phones: [
        { number: '(555) 010-0100', kind: 'work', primary: true },
        { number: '(555) 010-0102', kind: 'mobile', primary: false },
        { number: '(555) 010-0103', kind: 'other', primary: false },
      ],
      addresses: [{ kind: 'mailing', line1: '1 Main Street', city: 'Springfield', countryCode: 'US' }],
      status: 'active',
      customFields: {
        Department: { type: 'text', value: 'Purchasing' },
        Shoe_Size__c: { type: 'number', value: '9.5' },
      },
    });
  });

  it('names a contact with no name by its id, and leaves out a birthday that is not a date', () => {
    const bare = contactOf(SObject.parse({ Id: '003000000000002AAA', Name: null, Birthdate: '1990-02-30' }), view);
    expect(bare).toEqual({
      id: '003000000000002AAA',
      name: '003000000000002AAA',
      emails: [],
      phones: [],
      addresses: [],
      status: 'active',
      customFields: {},
    });
  });
});

const sent = (changes: object, clear: readonly string[] = [], given = view) =>
  contactSent(ContactUpdate.parse(changes), given, clear);

describe('contactSent', () => {
  it('sends the names, the company, the birthday and the one email address', () => {
    const got = sent({
      firstName: 'Ada',
      lastName: 'Example',
      title: 'Buyer',
      companyId: '001000000000001AAA',
      ownerId: '005000000000001AAA',
      birthday: '1990-04-05',
      emails: [{ address: 'ada@example.com', kind: 'work', primary: true }],
      customFields: { Shoe_Size__c: { type: 'number', value: '10' } },
    });
    expect(got).toEqual({
      ok: true,
      value: {
        FirstName: 'Ada',
        LastName: 'Example',
        Title: 'Buyer',
        AccountId: '001000000000001AAA',
        OwnerId: '005000000000001AAA',
        Birthdate: '1990-04-05',
        Email: 'ada@example.com',
        Shoe_Size__c: 10,
      },
    });
  });

  it('empties the email for an empty list, and refuses a second address', () => {
    expect(sent({ emails: [] })).toEqual({ ok: true, value: { Email: null } });
    const two = sent({
      emails: [
        { address: 'a@example.com', kind: 'work', primary: true },
        { address: 'b@example.com', kind: 'personal', primary: false },
      ],
    });
    expect(two).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'emails' }] } });
  });

  it('sends one number of each kind, empties the kinds left out, and refuses two of one kind', () => {
    const phones = [
      { number: '555 0100', kind: 'work', primary: true },
      { number: '555 0104', kind: 'home', primary: false },
    ];
    expect(sent({ phones })).toEqual({
      ok: true,
      value: { Phone: '555 0100', MobilePhone: null, HomePhone: '555 0104', OtherPhone: null, Fax: null },
    });
    const twice = sent({ phones: [...phones, { number: '555 0105', kind: 'home', primary: false }] });
    expect(twice).toMatchObject({ ok: false, error: { issues: [{ path: 'phones' }] } });
  });

  it('sends the mailing and the other address, and refuses a billing address', () => {
    const got = sent({ addresses: [{ kind: 'other', line1: '2 Side Road', city: 'Shelbyville' }] });
    expect(got).toMatchObject({
      ok: true,
      value: { MailingStreet: null, MailingCity: null, OtherStreet: '2 Side Road', OtherCity: 'Shelbyville' },
    });
    const billing = sent({ addresses: [{ kind: 'billing', city: 'A' }] });
    expect(billing).toMatchObject({ ok: false, error: { issues: [{ path: 'addresses' }] } });
  });

  it('empties the fields behind each unified field to clear', () => {
    expect(sent({}, ['title', 'birthday', 'emails'])).toEqual({
      ok: true,
      value: { Title: null, Birthdate: null, Email: null },
    });
  });
});
