import { RemoteId } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { fields } from '../../src/fields.js';
import { users } from '../../src/user.js';
import { callContext, fakeHttp } from './http.js';

const ada = {
  id: '3652397000000186017',
  full_name: 'Ada Example',
  first_name: 'Ada',
  last_name: 'Example',
  email: 'ada@example.test',
  status: 'active',
  time_zone: 'Europe/Berlin',
  created_time: '2026-01-05T10:00:00+01:00',
};

function all() {
  const { list, get } = users;
  if (!list || !get) throw new Error('an operation is missing');
  return { list, get };
}
const handlers = all();

describe('users', () => {
  it('lists active users only, unless the archived ones are asked for', async () => {
    const { http, sent } = fakeHttp([{ users: [ada], info: { more_records: true } }, { users: [ada] }]);
    const got = await handlers.list(callContext(http), {});
    await handlers.list(callContext(http), { includeArchived: true, cursor: '2' });
    expect(sent.map(({ query }) => query)).toEqual([
      { type: 'ActiveUsers', page: '1', per_page: '200' },
      { type: 'AllUsers', page: '2', per_page: '200' },
    ]);
    expect(got).toMatchObject({
      ok: true,
      value: {
        items: [{ id: ada.id, name: 'Ada Example', status: 'active', timeZone: 'Europe/Berlin' }],
        nextCursor: '2',
      },
    });
  });

  it('reads a user who is not active as archived', async () => {
    const { http } = fakeHttp([{ users: [{ ...ada, status: 'inactive' }] }]);
    const got = await handlers.get(callContext(http), RemoteId.parse(ada.id), {});
    expect(got.ok && got.value.status).toBe('archived');
  });

  it('says a user is not there when the answer is empty', async () => {
    const { http } = fakeHttp([null]);
    const got = await handlers.get(callContext(http), RemoteId.parse(ada.id), {});
    expect(got.ok ? 'ok' : got.error.code).toBe('not_found');
  });
});

describe('fields', () => {
  it('reads the fields of the module behind an object', async () => {
    const website = { api_name: 'Website', field_label: 'Website', data_type: 'website', custom_field: false };
    const { http, sent } = fakeHttp([{ fields: [website] }]);
    const got = await fields.list(callContext(http), 'company', undefined);
    expect(sent[0]).toMatchObject({
      url: 'https://www.zohoapis.eu/crm/v8/settings/fields',
      query: { module: 'Accounts' },
    });
    expect(got).toMatchObject({
      ok: true,
      value: { items: [{ key: 'Website', type: 'url', unifiedField: 'website' }] },
    });
  });

  it('gives users no fields without a request', async () => {
    const { http, sent } = fakeHttp([]);
    expect(await fields.list(callContext(http), 'user', undefined)).toEqual({ ok: true, value: { items: [] } });
    expect(sent).toEqual([]);
  });

  it('reads the home currency and time zone of the organization', async () => {
    const { http } = fakeHttp([{ org: [{ id: '1', iso_code: 'EUR', time_zone: 'Europe/Berlin' }] }]);
    const got = await fields.settings(callContext(http));
    expect(got).toEqual({ ok: true, value: { defaultCurrency: 'EUR', timeZone: 'Europe/Berlin' } });
  });
});

describe('the search of users by email', () => {
  it('reads the active users page by page, and keeps those with exactly the address', async () => {
    const bo = { ...ada, id: '3652397000000186018', email: 'bo@example.test' };
    const { http, sent } = fakeHttp([{ users: [bo, ada], info: { more_records: true } }]);
    const got = await users.search?.(callContext(http), { field: 'email', value: ' ADA@example.test ', cursor: '3' });
    expect(sent[0]).toMatchObject({ operation: 'user.search', query: { type: 'ActiveUsers', page: '3' } });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: ada.id }], nextCursor: '4' } });
  });

  it('gives a failure, and refuses another field without a request', async () => {
    const failed = await users.search?.(callContext(fakeHttp([{ users: 1 }]).http), {
      field: 'email',
      value: 'a@b.test',
    });
    expect(failed?.ok === false && failed.error.code).toBe('response_invalid');
    const { http, sent } = fakeHttp([]);
    const refused = await users.search?.(callContext(http), { field: 'name', value: 'Ada' });
    expect([refused?.ok === false && refused.error.code, sent]).toEqual(['unsupported', []]);
  });
});
