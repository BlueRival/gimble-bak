import { type FieldDefinition, Instant, ListQuery, CompanyCreate, RemoteId } from '@gimble/server';
import { type FieldCache, type Outcome, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { companies } from '../../src/company.js';
import { definitionOf } from '../../src/map/fields.js';
import { accountUnified } from '../../src/map/company.js';
import { Field } from '../../src/vendor/field.js';
import { callContext, fakeHttp } from './http.js';

const field = (api_name: string, data_type: string, more: object = {}) =>
  definitionOf('company', Field.parse({ api_name, data_type, field_label: api_name, custom_field: false, ...more }), {
    ...accountUnified,
  });
const definitions: readonly FieldDefinition[] = [
  field('Account_Name', 'text', { system_mandatory: true }),
  field('Website', 'website'),
  field('Annual_Revenue', 'currency'),
  field('Parent_Account', 'lookup'),
  field('Owner', 'ownerlookup'),
  field('Phone', 'phone'),
  field('Billing_Street', 'text'),
  field('Billing_City', 'text'),
  field('Modified_Time', 'datetime'),
  field('Tier', 'picklist', { custom_field: true, pick_list_values: [{ display_value: 'Gold', actual_value: 'g' }] }),
  field('Photo', 'imageupload', { custom_field: true }),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'EUR' }) }),
};
const id = RemoteId.parse('3652397000000649013');
const since = Instant.parse('2026-01-31T00:00:00.000Z');
const account = {
  id,
  Account_Name: 'Example Co',
  Website: 'https://www.example.test/about',
  Annual_Revenue: 1200.5,
  Parent_Account: { name: 'Example Group', id: '3652397000000649001' },
  Owner: { name: 'Ada Example', id: '3652397000000186017', email: 'ada@example.test' },
  Phone: '555-0100',
  Billing_Street: null,
  Billing_City: 'Berlin',
  Modified_Time: '2026-02-01T10:00:00+01:00',
  Tier: 'g',
};
const saved = { data: [{ code: 'SUCCESS', status: 'success', message: 'done', details: { id } }] };
const read = { data: [account] };
const queryOf = (body: object | undefined) => JSON.stringify(body ?? {});

const codeOf = <T>(got: Outcome<T>) => (got.ok ? 'ok' : got.error.code);

function all() {
  const { list, get, create, update, search, listDeleted } = companies;
  if (!list || !get || !create || !update || !search || !listDeleted) throw new Error('an operation is missing');
  return { list, get, create, update, search, listDeleted };
}
const handlers = all();

describe('companies', () => {
  it('reads an account as a company', async () => {
    const { http, sent } = fakeHttp([read]);
    const got = await handlers.get(callContext(http, cache), RemoteId.parse('x'), {});
    expect(codeOf(got)).toBe('not_found');
    const found = await handlers.get(callContext(http, cache), id, {});
    expect(sent[0]?.url).toBe(`https://www.zohoapis.eu/crm/v8/Accounts/${id}`);
    expect(found).toMatchObject({
      ok: true,
      value: {
        id,
        name: 'Example Co',
        domain: 'example.test',
        annualRevenue: { amount: '1200.5', currency: 'EUR' },
        parentCompanyId: '3652397000000649001',
        ownerId: '3652397000000186017',
        phones: [{ number: '555-0100', kind: 'work', primary: true }],
        addresses: [{ kind: 'billing', city: 'Berlin' }],
        updatedAt: '2026-02-01T09:00:00.000Z',
        customFields: { Tier: { type: 'enum', value: 'g' } },
      },
    });
  });

  it('says a record is not there when the answer is empty', async () => {
    const { http } = fakeHttp([null]);
    expect(codeOf(await handlers.get(callContext(http, cache), id, {}))).toBe('not_found');
  });

  it('lists changes oldest first, with the fields a query can name', async () => {
    const { http, sent } = fakeHttp([{ data: [account], info: { count: 1, more_records: true } }, {}]);
    const query = ListQuery.parse({ modifiedSince: since, pageSize: 1 });
    const got = await handlers.list(callContext(http, cache), query);
    const asked = queryOf(sent[0]?.body);
    expect(sent[0]).toMatchObject({ method: 'POST', url: 'https://www.zohoapis.eu/crm/v8/coql', retrySafe: true });
    expect(asked).toContain("where Modified_Time >= '2026-01-31T00:00:00+00:00' order by Modified_Time, id limit 1");
    expect(asked).toContain('Tier');
    expect(asked).not.toContain('Photo');
    const cursor = got.ok ? got.value.nextCursor : undefined;
    expect(cursor).toBeDefined();
    await handlers.list(callContext(http, cache), { ...query, ...(cursor === undefined ? {} : { cursor }) });
    const time = '2026-02-01T09:00:00+00:00';
    expect(queryOf(sent[1]?.body)).toContain(
      `where ((Modified_Time > '${time}') or (Modified_Time = '${time}' and id > '${id}')) order by`,
    );
  });

  it('refuses a cursor that did not come from a list', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await handlers.list(callContext(http, cache), { cursor: 'made up' });
    expect(codeOf(got)).toBe('validation_failed');
    expect(sent).toEqual([]);
  });

  it('creates an account and reads it back', async () => {
    const { http, sent } = fakeHttp([saved, read]);
    const changes = CompanyCreate.parse({
      name: 'Example Co',
      parentCompanyId: '3652397000000649001',
      annualRevenue: { amount: '10.50' },
      customFields: { Tier: { type: 'enum', value: 'g' } },
    });
    const got = await handlers.create(callContext(http, cache), changes);
    expect(sent[0]).toMatchObject({ method: 'POST', retrySafe: false });
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: {
        data: [
          {
            Account_Name: 'Example Co',
            Parent_Account: { id: '3652397000000649001' },
            Annual_Revenue: 10.5,
            Tier: 'g',
          },
        ],
      },
    });
    expect(got.ok && got.value.id).toBe(id);
  });

  it('reports the failure of the one record even when the call itself succeeded', async () => {
    const failed = { data: [{ code: 'DUPLICATE_DATA', status: 'error', message: 'duplicate data', details: {} }] };
    const { http } = fakeHttp([failed]);
    const got = await handlers.create(callContext(http, cache), { name: 'Example Co' });
    expect(codeOf(got)).toBe('duplicate');
  });

  it('empties the fields named in clear', async () => {
    const { http, sent } = fakeHttp([saved, read]);
    await handlers.update(callContext(http, cache), id, { changes: {}, options: { clear: ['website'] } });
    expect(sent[0]).toMatchObject({ method: 'PUT', body: { value: { data: [{ Website: null }] } } });
  });

  it('keeps only exact matches of a search, and never sends a quote inside a query', async () => {
    const other = { ...account, Account_Name: "O'Brien and Sons" };
    const { http, sent } = fakeHttp([{ data: [{ ...account, Account_Name: "O'Brien" }, other] }]);
    const got = await handlers.search(callContext(http, cache), { field: 'name', value: "O'Brien" });
    expect(queryOf(sent[0]?.body)).toContain("where (Account_Name like '%Brien%') and (id is not null) order by id");
    expect(got.ok && got.value.items.map(({ name }) => name)).toEqual(["O'Brien"]);
  });

  it('lists deleted accounts by time, page by page', async () => {
    const row = (n: number) => ({ id: `36523970000006490${n}`, deleted_time: '2026-02-01T10:00:00+01:00' });
    const { http, sent } = fakeHttp([{ data: [row(10)], info: { more_records: true } }]);
    const got = await handlers.listDeleted(callContext(http, cache), { since });
    expect(sent[0]).toMatchObject({
      url: 'https://www.zohoapis.eu/crm/v8/Accounts/deleted',
      headers: { 'if-modified-since': '2026-01-31T00:00:00+00:00' },
      query: { type: 'all', page: '1' },
    });
    expect(got).toEqual({
      ok: true,
      value: { items: [{ id: '3652397000000649010', deletedAt: '2026-02-01T09:00:00.000Z' }], nextCursor: '2' },
    });
  });
});
