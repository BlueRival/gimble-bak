import { FieldDefinition, LeadUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { leadColumns, leadOf, leadSent, queueDefinition } from '../../src/map/lead.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'lead',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

const addressParts = ['Street', 'City', 'State', 'PostalCode', 'Country', 'CountryCode'];

/** The fields of an org with country codes and a custom field. */
const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Name', 'text', { unifiedField: 'name', readOnly: true }),
  define('FirstName', 'text', { unifiedField: 'firstName' }),
  define('LastName', 'text', { unifiedField: 'lastName' }),
  define('Title', 'text', { unifiedField: 'title' }),
  define('Company', 'text', { unifiedField: 'companyName' }),
  define('Website', 'url', { unifiedField: 'website' }),
  define('LeadSource', 'enum', { unifiedField: 'source', options: [{ key: 'Web', label: 'Web', active: true }] }),
  define('Status', 'enum', { unifiedField: 'leadStatus', options: [{ key: 'Open', label: 'Open', active: true }] }),
  define('OwnerId', 'reference', { unifiedField: 'ownerId' }),
  define('IsConverted', 'boolean', { unifiedField: 'converted', readOnly: true }),
  define('ConvertedAccountId', 'reference', { unifiedField: 'convertedCompanyId', readOnly: true }),
  define('ConvertedContactId', 'reference', { unifiedField: 'convertedContactId', readOnly: true }),
  define('ConvertedOpportunityId', 'reference', { unifiedField: 'convertedDealId', readOnly: true }),
  define('ConvertedDate', 'date', { readOnly: true }),
  define('Email', 'email', { unifiedField: 'emails' }),
  ...['Phone', 'MobilePhone', 'Fax'].map((key) => define(key, 'phone', { unifiedField: 'phones' })),
  ...addressParts.map((part) => define(part, 'text', { unifiedField: 'addresses' })),
  define('Industry', 'text'),
  queueDefinition('lead'),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };

const user = '005000000000001AAA';
const queue = '00G000000000001AAA';

const lead = (extra: object = {}) =>
  SObject.parse({
    attributes: { type: 'Lead', url: '/services/data/v67.0/sobjects/Lead/00Q000000000001AAA' },
    Id: '00Q000000000001AAA',
    Name: 'Ada Example',
    FirstName: 'Ada',
    LastName: 'Example',
    Title: 'Buyer',
    Company: 'Example Ltd',
    Website: 'https://example.com',
    LeadSource: 'Web',
    Status: 'Open',
    OwnerId: user,
    Owner: { attributes: { type: 'Name' }, Type: 'User' },
    IsConverted: false,
    ConvertedAccountId: null,
    ConvertedContactId: null,
    ConvertedOpportunityId: null,
    ConvertedDate: null,
    Email: 'ada@example.com',
    Phone: '(555) 010-0100',
    MobilePhone: null,
    Fax: '(555) 010-0101',
    Street: '1 Main Street\nSuite 4',
    City: 'Springfield',
    CountryCode: 'US',
    Industry: 'Retail',
    CreatedDate: '2026-01-02T03:04:05.000+0000',
    SystemModstamp: '2026-02-03T04:05:06.000+0000',
    ...extra,
  });

describe('leadOf', () => {
  it('maps a lead owned by a user, with the work number as the primary phone and the one address as other', () => {
    expect(leadOf(lead(), view)).toEqual({
      id: '00Q000000000001AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      name: 'Ada Example',
      firstName: 'Ada',
      lastName: 'Example',
      title: 'Buyer',
      companyName: 'Example Ltd',
      website: 'https://example.com',
      source: 'Web',
      leadStatus: 'Open',
      ownerId: user,
      emails: [{ address: 'ada@example.com', kind: 'other', primary: true }],
      phones: [
        { number: '(555) 010-0100', kind: 'work', primary: true },
        { number: '(555) 010-0101', kind: 'fax', primary: false },
      ],
      addresses: [{ kind: 'other', line1: '1 Main Street', line2: 'Suite 4', city: 'Springfield', countryCode: 'US' }],
      converted: false,
      status: 'active',
      customFields: { Industry: { type: 'text', value: 'Retail' } },
    });
  });

  it('gives an owner that is a queue as the queue field, not as the owner', () => {
    const got = leadOf(lead({ OwnerId: queue, Owner: { attributes: { type: 'Name' }, Type: 'Queue' } }), view);
    expect(got.ownerId).toBeUndefined();
    expect(got.customFields).toEqual({
      Industry: { type: 'text', value: 'Retail' },
      owner_queue: { type: 'text', value: queue },
    });
  });

  it('keeps the owner when the record does not say what kind of owner it is', () => {
    expect(leadOf(lead({ Owner: null }), view).ownerId).toBe(user);
  });

  it('maps a converted lead with the records it became, and keeps the date of the conversion as a field', () => {
    const got = leadOf(
      lead({
        IsConverted: true,
        ConvertedAccountId: '001000000000001AAA',
        ConvertedContactId: '003000000000001AAA',
        ConvertedOpportunityId: '006000000000001AAA',
        ConvertedDate: '2026-03-04',
      }),
      view,
    );
    expect(got).toMatchObject({
      converted: true,
      convertedCompanyId: '001000000000001AAA',
      convertedContactId: '003000000000001AAA',
      convertedDealId: '006000000000001AAA',
      customFields: { ConvertedDate: { type: 'date', value: '2026-03-04' } },
    });
    expect(got.convertedAt).toBeUndefined();
  });

  it('names a lead with no name by its id, and reads one with no conversion flag as not converted', () => {
    expect(leadOf(SObject.parse({ Id: '00Q000000000002AAA' }), view)).toEqual({
      id: '00Q000000000002AAA',
      name: '00Q000000000002AAA',
      emails: [],
      phones: [],
      addresses: [],
      converted: false,
      status: 'active',
      customFields: {},
    });
  });
});

const sent = (changes: object, clear: readonly string[] = []) => leadSent(LeadUpdate.parse(changes), view, clear);

describe('leadSent', () => {
  it('sends the names, the company, the website, the source, the status, the owner and the one email', () => {
    const got = sent({
      firstName: 'Ada',
      lastName: 'Example',
      title: 'Buyer',
      companyName: 'Example Ltd',
      website: 'https://example.com',
      source: 'Web',
      leadStatus: 'Open',
      ownerId: user,
      emails: [{ address: 'ada@example.com', kind: 'work', primary: true }],
    });
    expect(got).toEqual({
      ok: true,
      value: {
        FirstName: 'Ada',
        LastName: 'Example',
        Title: 'Buyer',
        Company: 'Example Ltd',
        Website: 'https://example.com',
        LeadSource: 'Web',
        Status: 'Open',
        OwnerId: user,
        Email: 'ada@example.com',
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

  it('sends the work, mobile and fax numbers, and refuses a home number', () => {
    expect(sent({ phones: [{ number: '555 0102', kind: 'mobile', primary: true }] })).toEqual({
      ok: true,
      value: { Phone: null, MobilePhone: '555 0102', Fax: null },
    });
    const home = sent({ phones: [{ number: '555 0104', kind: 'home', primary: true }] });
    expect(home).toMatchObject({ ok: false, error: { issues: [{ path: 'phones' }] } });
  });

  it('sends the one address into the fields with no prefix, and refuses a mailing address', () => {
    const got = sent({ addresses: [{ kind: 'other', line1: '2 Side Road', city: 'Shelbyville' }] });
    expect(got).toMatchObject({ ok: true, value: { Street: '2 Side Road', City: 'Shelbyville', State: null } });
    const mailing = sent({ addresses: [{ kind: 'mailing', city: 'A' }] });
    expect(mailing).toMatchObject({ ok: false, error: { issues: [{ path: 'addresses' }] } });
  });

  it('empties the fields behind each unified field to clear', () => {
    expect(sent({}, ['title', 'companyName', 'website', 'source'])).toEqual({
      ok: true,
      value: { Title: null, Company: null, Website: null, LeadSource: null },
    });
  });
});

describe('leadColumns', () => {
  it('reads the kind of owner in place of the queue field, which no lead holds', () => {
    expect(leadColumns(['Id', 'OwnerId', 'owner_queue', 'Industry'])).toEqual([
      'Id',
      'OwnerId',
      'Industry',
      'Owner.Type',
    ]);
  });
});

describe('queueDefinition', () => {
  it('is a read only text field that is not custom', () => {
    expect(queueDefinition('lead')).toEqual({
      objectType: 'lead',
      key: 'owner_queue',
      label: 'Owner queue',
      type: 'text',
      custom: false,
      required: false,
      readOnly: true,
    });
  });
});
