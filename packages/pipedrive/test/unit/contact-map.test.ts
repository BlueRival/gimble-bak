import { describe, expect, it } from 'vitest';
import { Contact, ContactUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { contactOf, newPersonSent, personSent } from '../../src/map/contact.js';
import { Person } from '../../src/vendor/person.js';

const view = { definitions: [], settings: TenantSettings.parse({}) };

/** The person of the docs sample for GET /api/v2/persons/{id}. */
const sample = {
  id: 1,
  name: 'Person Name',
  first_name: 'Person',
  last_name: 'Name',
  owner_id: 1,
  org_id: 1,
  add_time: '2021-01-01T00:00:00Z',
  update_time: '2021-01-01T00:00:00Z',
  emails: [
    { value: 'email1@email.com', primary: true, label: 'work' },
    { value: 'email2@email.com', primary: false, label: 'home' },
  ],
  phones: [
    { value: '12345', primary: true, label: 'work' },
    { value: '54321', primary: false, label: 'home' },
  ],
  is_deleted: false,
  visible_to: 3,
  label_ids: [1, 2, 3],
  picture_id: 1,
  custom_fields: {},
  notes: 'Notes from contact sync',
  im: [{ value: 'skype_user', primary: true, label: 'skype' }],
  birthday: '2000-12-31',
  job_title: 'Manager',
  postal_address: {
    value: '123 Main St',
    country: 'USA',
    admin_area_level_1: 'CA',
    admin_area_level_2: 'Santa Clara',
    locality: 'Sunnyvale',
    sublocality: 'Downtown',
    route: 'Main St',
    street_number: '123',
    subpremise: 'Apt 1',
    postal_code: '94085',
  },
};
const read = (changes: object = {}) => contactOf(Person.parse({ ...sample, ...changes }), view);
const sent = (changes: object, clear: readonly string[] = []) => personSent(ContactUpdate.parse(changes), view, clear);

describe('contactOf', () => {
  it('reads the docs sample into a valid contact', () => {
    const contact = read();
    expect(Contact.safeParse(contact).success).toBe(true);
    expect(contact).toMatchObject({
      id: '1',
      name: 'Person Name',
      firstName: 'Person',
      lastName: 'Name',
      title: 'Manager',
      ownerId: '1',
      companyId: '1',
      birthday: '2000-12-31',
      createdAt: '2021-01-01T00:00:00Z',
      status: 'active',
    });
    expect(contact.addresses).toEqual([
      {
        kind: 'mailing',
        line1: '123 Main St',
        line2: 'Apt 1',
        city: 'Sunnyvale',
        region: 'CA',
        postalCode: '94085',
        country: 'USA',
      },
    ]);
  });

  it('reads the work and home labels, and any other label as other', () => {
    const contact = read({
      emails: [...sample.emails, { value: 'email3@email.com', primary: false, label: 'custom' }],
      phones: [...sample.phones, { value: '99999', primary: false }],
    });
    expect(contact.emails.map(({ kind }) => kind)).toEqual(['work', 'personal', 'other']);
    expect(contact.phones.map(({ kind }) => kind)).toEqual(['work', 'home', 'other']);
  });

  it('keeps one primary email and drops empty addresses', () => {
    const contact = read({
      emails: [
        { value: 'a@example.com', primary: true },
        { value: ' ', primary: true },
        { value: 'b@example.com', primary: true },
      ],
      phones: null,
    });
    expect(contact.emails).toEqual([
      { address: 'a@example.com', kind: 'other', primary: true },
      { address: 'b@example.com', kind: 'other', primary: false },
    ]);
    expect(contact.phones).toEqual([]);
  });

  it('builds the name from its parts when Pipedrive sends none', () => {
    expect(read({ name: null, first_name: 'Ann', last_name: null }).name).toBe('Ann');
    expect(read({ name: '', first_name: ' ', last_name: 'Lee' }).name).toBe('Lee');
  });

  it('leaves out a birthday that is not a date, and fields Pipedrive left empty', () => {
    const contact = read({
      birthday: '2021-02-30',
      job_title: null,
      org_id: null,
      owner_id: null,
      postal_address: null,
    });
    expect(contact).not.toHaveProperty('birthday');
    expect(contact).not.toHaveProperty('title');
    expect(contact).not.toHaveProperty('companyId');
    expect(contact).not.toHaveProperty('ownerId');
    expect(contact.addresses).toEqual([]);
  });
});

describe('personSent', () => {
  it('sends emails and phones with the labels the docs name, and none for other kinds', () => {
    const body = sent({
      emails: [
        { address: 'a@example.com', kind: 'work', primary: true },
        { address: 'b@example.com', kind: 'other', primary: false },
      ],
      phones: [{ number: '555', kind: 'mobile', primary: true }],
    });
    expect(body).toEqual({
      ok: true,
      value: {
        emails: [
          { value: 'a@example.com', primary: true, label: 'work' },
          { value: 'b@example.com', primary: false },
        ],
        phones: [{ value: '555', primary: true }],
      },
    });
  });

  it('sends the owner and custom fields, and clears the owner and company with null', () => {
    const changes = { ownerId: '7', customFields: { ['a'.repeat(40)]: { type: 'text', value: 'x' } } };
    expect(sent(changes, ['ownerId', 'companyId'])).toEqual({
      ok: true,
      value: { owner_id: 7, org_id: null, custom_fields: { ['a'.repeat(40)]: 'x' } },
    });
  });

  it('refuses a company id that is not a Pipedrive id', () => {
    expect(sent({ companyId: 'abc' })).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });

  it('sends both name parts on a create, and only those given on an update', () => {
    const changes = ContactUpdate.parse({ firstName: 'Ann' });
    expect(newPersonSent(changes, view, [])).toEqual({ ok: true, value: { first_name: 'Ann', last_name: '' } });
    expect(personSent(changes, view, [])).toEqual({ ok: true, value: { first_name: 'Ann' } });
  });
});
