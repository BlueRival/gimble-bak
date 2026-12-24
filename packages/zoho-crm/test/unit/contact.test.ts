import { ContactCreate, RemoteId } from '@gimble/server';
import { type FieldCache, type Outcome, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { contacts } from '../../src/contact.js';
import { definitionOf } from '../../src/map/fields.js';
import { contactUnified } from '../../src/map/contact.js';
import { Field } from '../../src/vendor/field.js';
import { callContext, fakeHttp } from './http.js';

const field = (api_name: string, data_type: string) =>
  definitionOf('contact', Field.parse({ api_name, data_type, field_label: api_name }), contactUnified);
const definitions = [
  field('Last_Name', 'text'),
  field('Email', 'email'),
  field('Secondary_Email', 'email'),
  field('Phone', 'phone'),
  field('Mobile', 'phone'),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};
const id = RemoteId.parse('3652397000000649013');
const contact = {
  id,
  Full_Name: 'Ada Example',
  First_Name: 'Ada',
  Last_Name: 'Example',
  Email: 'ada@example.test',
  Secondary_Email: 'ada@home.test',
  Mobile: '+1 555 0100',
  Date_of_Birth: '1990-02-03',
  Account_Name: { name: 'Example Co', id: '3652397000000649001' },
};
const saved = { data: [{ code: 'SUCCESS', status: 'success', details: { id } }] };
const codeOf = <T>(got: Outcome<T>) => (got.ok ? 'ok' : got.error.code);

function all() {
  const { get, create, search } = contacts;
  if (!get || !create || !search) throw new Error('an operation is missing');
  return { get, create, search };
}
const handlers = all();

describe('contacts', () => {
  it('reads both email addresses, the birthday and the company', async () => {
    const { http } = fakeHttp([{ data: [contact] }]);
    const got = await handlers.get(callContext(http, cache), id, {});
    expect(got).toMatchObject({
      ok: true,
      value: {
        name: 'Ada Example',
        firstName: 'Ada',
        birthday: '1990-02-03',
        companyId: '3652397000000649001',
        emails: [
          { address: 'ada@example.test', primary: true },
          { address: 'ada@home.test', primary: false },
        ],
        phones: [{ number: '+1 555 0100', kind: 'mobile', primary: false }],
      },
    });
  });

  it('writes the primary address first, whatever order the addresses come in', async () => {
    const { http, sent } = fakeHttp([saved, { data: [contact] }]);
    const changes = ContactCreate.parse({
      lastName: 'Example',
      emails: [
        { address: 'ada@home.test', kind: 'other', primary: false },
        { address: 'ada@example.test', kind: 'work', primary: true },
      ],
    });
    await handlers.create(callContext(http, cache), changes);
    expect(sent[0]?.body).toMatchObject({
      value: { data: [{ Last_Name: 'Example', Email: 'ada@example.test', Secondary_Email: 'ada@home.test' }] },
    });
  });

  it('refuses a third email address', async () => {
    const { http, sent } = fakeHttp([]);
    const emails = ['a', 'b', 'c'].map((name) => ({ address: `${name}@example.test`, kind: 'other', primary: false }));
    const got = await handlers.create(callContext(http, cache), ContactCreate.parse({ lastName: 'Example', emails }));
    expect(codeOf(got)).toBe('validation_failed');
    expect(sent).toEqual([]);
  });

  it('finds an email address in either field', async () => {
    const { http, sent } = fakeHttp([{ data: [contact] }]);
    const got = await handlers.search(callContext(http, cache), { field: 'email', value: 'ADA@home.test' });
    expect(JSON.stringify(sent[0]?.body)).toContain("(Email = 'ada@home.test' or Secondary_Email = 'ada@home.test')");
    expect(got.ok && got.value.items).toHaveLength(1);
  });

  it('finds a phone number with the search endpoint, and drops the numbers that only look alike', async () => {
    const other = { ...contact, id: '3652397000000649014', Mobile: '+1 555 0199' };
    const { http, sent } = fakeHttp([{ data: [contact, other], info: { more_records: true } }]);
    const got = await handlers.search(callContext(http, cache), { field: 'phone', value: '+15550100' });
    expect(sent[0]).toMatchObject({
      url: 'https://www.zohoapis.eu/crm/v8/Contacts/search',
      query: { phone: '+15550100', page: '1' },
    });
    expect(got.ok && got.value.items.map((found) => found.id)).toEqual([id]);
    expect(got.ok && got.value.nextCursor).toBe('2');
  });
});
