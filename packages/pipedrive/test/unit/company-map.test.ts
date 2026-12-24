import { describe, expect, it } from 'vitest';
import { CompanyCreate, CompanyUpdate, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { companyOf, organizationSent } from '../../src/map/company.js';
import { readCustom } from '../../src/map/record.js';
import { Organization } from '../../src/vendor/organization.js';

const hash = (letter: string) => letter.repeat(40);
const field = (key: string, type: string, extra: object = {}) =>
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
  field(hash('a'), 'text'),
  field(hash('b'), 'number'),
  field(hash('c'), 'money'),
  field(hash('d'), 'enum', { options: [{ key: '1', label: 'One', active: true }] }),
  field(hash('e'), 'multi_enum', { options: [{ key: '1', label: 'One', active: true }] }),
  field(hash('f'), 'date'),
  field(hash('g'), 'user'),
  field(hash('h'), 'reference', { referenceTo: ['contact'] }),
  field(hash('i'), 'unsupported'),
  field('linkedin', 'url', { custom: false, readOnly: true }),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'EUR' }) };

/** The organization of the docs sample for GET /api/v2/organizations/{id}. */
const sample = {
  id: 1,
  name: 'Organization Name',
  owner_id: 1,
  add_time: '2021-01-01T00:00:00Z',
  update_time: '2021-01-01T00:00:00Z',
  address: {
    value: '123 Main St',
    country: 'USA',
    admin_area_level_1: 'CA',
    admin_area_level_2: 'Santa Clara',
    locality: 'Sunnyvale',
    sublocality: 'Downtown',
    route: 'Main St',
    street_number: '123',
    subpremise: '123A',
    postal_code: '94085',
  },
  is_deleted: false,
  visible_to: 7,
  label_ids: [1, 2, 3],
  website: 'https://www.company.com',
  linkedin: 'https://linkedin.com/company',
  industry: 2,
  annual_revenue: 0,
  employee_count: 10,
  custom_fields: {},
};
const read = (changes: object) => companyOf(Organization.parse({ ...sample, ...changes }), view);

describe('companyOf', () => {
  it('maps the docs sample', () => {
    expect(read({})).toEqual({
      id: '1',
      name: 'Organization Name',
      website: 'https://www.company.com',
      industry: '2',
      employeeCount: 10,
      ownerId: '1',
      createdAt: '2021-01-01T00:00:00Z',
      updatedAt: '2021-01-01T00:00:00Z',
      addresses: [
        {
          kind: 'other',
          line1: '123 Main St',
          line2: '123A',
          city: 'Sunnyvale',
          region: 'CA',
          postalCode: '94085',
          country: 'USA',
        },
      ],
      emails: [],
      phones: [],
      status: 'active',
      customFields: { linkedin: { type: 'url', value: 'https://linkedin.com/company' } },
    });
  });

  it('leaves out what is empty, and reads an address that has only its full text', () => {
    const company = read({
      update_time: null,
      website: '',
      industry: null,
      employee_count: null,
      owner_id: null,
      linkedin: null,
      address: { value: '1 Example Way, Springfield' },
    });
    expect(company).not.toHaveProperty('updatedAt');
    expect(company).not.toHaveProperty('website');
    expect(company).not.toHaveProperty('industry');
    expect(company).not.toHaveProperty('ownerId');
    expect(company.addresses).toEqual([{ kind: 'other', line1: '1 Example Way, Springfield' }]);
    expect(read({ address: null }).addresses).toEqual([]);
    expect(read({ address: { value: '' } }).addresses).toEqual([]);
  });

  it('reads an offset time as UTC and drops one that is not a time', () => {
    expect(read({ add_time: '2021-01-01T02:00:00+02:00' }).createdAt).toBe('2021-01-01T00:00:00.000Z');
    expect(read({ add_time: 'soon' })).not.toHaveProperty('createdAt');
    expect(read({ add_time: '2021-02-30T02:00:00+02:00' })).not.toHaveProperty('createdAt');
  });

  it('reads an organization with no name or no custom fields, and skips custom fields in an unknown shape', () => {
    expect(read({ name: null }).name).toBe('');
    expect(Object.keys(read({ custom_fields: null }).customFields)).toEqual(['linkedin']);
    expect(Object.keys(readCustom({ custom_fields: 'odd' }, view))).toEqual([]);
  });

  it('reads each custom field type, and skips values that do not fit their type', () => {
    const custom = {
      [hash('a')]: 'Blue',
      [hash('b')]: 12.5,
      [hash('c')]: { value: 2300, currency: 'USD' },
      [hash('d')]: 1,
      [hash('e')]: [1, 2],
      [hash('f')]: '2026-03-01',
      [hash('g')]: 4,
      [hash('h')]: 9,
      [hash('i')]: '10:00:00',
      [hash('z')]: 'not a known field',
    };
    expect(read({ custom_fields: custom, linkedin: null }).customFields).toEqual({
      [hash('a')]: { type: 'text', value: 'Blue' },
      [hash('b')]: { type: 'number', value: '12.5' },
      [hash('c')]: { type: 'money', value: { amount: '2300', currency: 'USD' } },
      [hash('d')]: { type: 'enum', value: '1' },
      [hash('e')]: { type: 'multi_enum', value: ['1', '2'] },
      [hash('f')]: { type: 'date', value: '2026-03-01' },
      [hash('g')]: { type: 'user', value: '4' },
      [hash('h')]: { type: 'reference', value: { objectType: 'contact', id: '9' } },
    });
    const wrong = { [hash('a')]: 3, [hash('b')]: 1e21, [hash('c')]: 5, [hash('e')]: 'x', [hash('f')]: null };
    expect(read({ custom_fields: wrong, linkedin: null }).customFields).toEqual({});
  });
});

const create = (input: object) => organizationSent(CompanyCreate.parse({ name: 'Example Co', ...input }), view, []);
const update = (input: object, clear: readonly string[] = []) =>
  organizationSent(CompanyUpdate.parse(input), view, clear);

describe('organizationSent', () => {
  it('sends each field, with the full address text the docs ask for', () => {
    const address = {
      kind: 'billing',
      line1: '1 Example Way',
      line2: 'Suite 2',
      city: 'Springfield',
      postalCode: '12345',
    };
    const sent = create({
      website: 'https://example.com',
      industry: '3',
      employeeCount: 40,
      ownerId: '5',
      addresses: [address],
    });
    expect(sent).toEqual({
      ok: true,
      value: {
        name: 'Example Co',
        website: 'https://example.com',
        industry: 3,
        employee_count: 40,
        owner_id: 5,
        address: {
          value: '1 Example Way, Suite 2, Springfield, 12345',
          route: '1 Example Way',
          subpremise: 'Suite 2',
          locality: 'Springfield',
          postal_code: '12345',
        },
      },
    });
  });

  it('refuses an id or option key that is not a number, and a second address', () => {
    expect(create({ industry: 'Finance' })).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(create({ ownerId: 'x1' })).toMatchObject({ ok: false, error: { issues: [{ path: 'ownerId' }] } });
    const two = [
      { kind: 'other', city: 'A' },
      { kind: 'other', city: 'B' },
    ];
    expect(create({ addresses: two })).toMatchObject({ ok: false, error: { issues: [{ path: 'addresses' }] } });
  });

  it('clears with null, and clears the address with an empty object', () => {
    expect(update({}, ['website', 'industry', 'addresses'])).toEqual({
      ok: true,
      value: { website: null, industry: null, address: {} },
    });
    expect(update({ addresses: [] })).toEqual({ ok: true, value: { address: {} } });
  });

  it('writes custom fields in the formats the docs give', () => {
    const changes = {
      [hash('a')]: { type: 'text', value: 'Blue' },
      [hash('b')]: { type: 'number', value: '12.5' },
      [hash('c')]: { type: 'money', value: { amount: '2300', currency: 'USD' } },
      [hash('d')]: { type: 'enum', value: '1' },
      [hash('e')]: { type: 'multi_enum', value: ['1', '2'] },
      [hash('f')]: { type: 'clear' },
      [hash('g')]: { type: 'user', value: '4' },
      [hash('h')]: { type: 'reference', value: { id: '9' } },
    };
    expect(update({ customFields: changes })).toEqual({
      ok: true,
      value: {
        custom_fields: {
          [hash('a')]: 'Blue',
          [hash('b')]: 12.5,
          [hash('c')]: { value: 2300, currency: 'USD' },
          [hash('d')]: 1,
          [hash('e')]: [1, 2],
          [hash('f')]: null,
          [hash('g')]: 4,
          [hash('h')]: 9,
        },
      },
    });
  });

  it('clears an empty set with null, and refuses values Pipedrive cannot hold', () => {
    const empty = update({ customFields: { [hash('e')]: { type: 'multi_enum', value: [] } } });
    expect(empty).toEqual({ ok: true, value: { custom_fields: { [hash('e')]: null } } });
    const bad = update({ customFields: { [hash('d')]: { type: 'enum', value: 'One' } } });
    expect(bad).toMatchObject({ ok: false, error: { issues: [{ path: `customFields.${hash('d')}` }] } });
    const flag = update({ customFields: { [hash('a')]: { type: 'boolean', value: true } } });
    expect(flag).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });
});
