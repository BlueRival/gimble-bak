import { CompanyCreate, CompanyUpdate, FieldDefinition, ListQuery, RemoteId } from 'gimble';
import {
  type CallContext,
  Credentials,
  fail,
  type FieldCache,
  type HttpClient,
  TenantSettings,
  TenantSummary,
} from 'gimble/connector';
import { describe, expect, it } from 'vitest';
import { companies } from '../../src/company.js';
import { fields } from '../../src/fields.js';
import { authContext, fakeHttp } from './http.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'company',
    key: 'name',
    label: 'Name',
    type: 'text',
    custom: false,
    required: false,
    readOnly: false,
    unifiedField: 'name',
  }),
  FieldDefinition.parse({
    objectType: 'company',
    key: 'tier_note',
    label: 'Tier note',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const settings = TenantSettings.parse({ defaultCurrency: 'USD' });
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: settings }),
};
const refused = fail('permission_denied', 'No access.');

function context(http: HttpClient, fieldCache: FieldCache = cache): CallContext {
  return {
    ...authContext(http),
    tenant: TenantSummary.parse({ tenantId: '7', attributes: {} }),
    credentials: Credentials.parse({ kind: 'api_key', apiKey: 'key-1', attributes: {} }),
    fields: fieldCache,
  };
}

const record = { id: '12', properties: { name: 'Example Ltd' }, createdAt: '2026-01-02T03:04:05Z' };
const id = RemoteId.parse('12');

function handlers() {
  const { list, get, create, update } = companies;
  if (list === undefined || get === undefined || create === undefined || update === undefined)
    throw new Error('missing');
  return { list, get, create, update };
}

describe('company handlers', () => {
  it('returns a failure to load the field definitions and sends nothing', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await handlers().list(
      context(http, { ...cache, definitions: async () => refused }),
      ListQuery.parse({}),
    );
    expect([got, sent]).toEqual([refused, []]);
  });

  it('returns a failure to load the settings and sends nothing', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await handlers().get(context(http, { ...cache, settings: async () => refused }), id, {});
    expect([got, sent]).toEqual([refused, []]);
  });

  it('refuses a write HubSpot cannot store and sends nothing', async () => {
    const { http, sent } = fakeHttp([]);
    const changes = CompanyCreate.parse({ name: 'Example Ltd', annualRevenue: { amount: '10', currency: 'EUR' } });
    const got = await handlers().create(context(http), changes);
    expect([got.ok, sent]).toEqual([false, []]);
  });

  it('lists 100 at a time when no page size is given, and never more', async () => {
    const { http, sent } = fakeHttp([{ results: [record] }, { results: [] }]);
    const first = await handlers().list(context(http), ListQuery.parse({}));
    await handlers().list(context(http), ListQuery.parse({ pageSize: 500 }));
    expect(sent.map(({ query }) => query?.['limit'])).toEqual(['100', '100']);
    expect(first).toMatchObject({ ok: true, value: { items: [{ name: 'Example Ltd' }] } });
    expect(first.ok && 'nextCursor' in first.value).toBe(false);
  });

  it('asks for the unified properties and only the custom fields wanted', async () => {
    const { http, sent } = fakeHttp([record, record]);
    await handlers().get(context(http), id, { fields: [] });
    await handlers().get(context(http), id, {});
    expect(sent.map(({ query }) => query?.['properties'])).toEqual(['name', 'name,tier_note']);
  });

  it('updates without clearing anything when no field is cleared', async () => {
    const { http, sent } = fakeHttp([record]);
    await handlers().update(context(http), id, {
      changes: CompanyUpdate.parse({ website: 'https://example.com' }),
      options: {},
    });
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { properties: { website: 'https://example.com' } } });
  });
});

describe('fields', () => {
  it('has no fields for an object this connector does not read', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await fields.list(context(http), 'contact');
    expect([got.ok || got.error.code, sent]).toEqual(['unsupported', []]);
  });
});
