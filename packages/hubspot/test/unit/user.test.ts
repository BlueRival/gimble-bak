import { ListQuery, RemoteId, SearchQuery } from '@gimble/server';
import {
  type CallContext,
  Credentials,
  fail,
  type HttpClient,
  type HttpRequest,
  TenantSettings,
  TenantSummary,
} from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { userOf } from '../../src/map/user.js';
import { users } from '../../src/user.js';
import { authContext, fakeHttp } from './http.js';

const ownersUrl = 'https://api.hubapi.com/crm/owners/2026-09';
const person = {
  id: '41',
  type: 'PERSON',
  email: 'ada@example.com',
  firstName: 'Ada',
  lastName: 'Example',
  userId: 9,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-02-03T04:05:06.000Z',
  archived: false,
};
const queue = { ...person, id: '42', type: 'QUEUE', email: 'queue@example.com', firstName: 'Support', lastName: '' };

function context(http: HttpClient): CallContext {
  return {
    ...authContext(http),
    tenant: TenantSummary.parse({ tenantId: '7', attributes: {} }),
    credentials: Credentials.parse({ kind: 'api_key', apiKey: 'key-1', attributes: {} }),
    fields: {
      definitions: async () => ({ ok: true, value: [] }),
      settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
    },
  };
}

function handlers() {
  const { list, get, search } = users;
  if (list === undefined || get === undefined || search === undefined) throw new Error('missing');
  return { list, get, search };
}

/** An HTTP client that answers the first request with not found, and the next with `body`. */
function notFoundFirst(body: object) {
  const { http, sent } = fakeHttp([{}, body]);
  const json: HttpClient['json'] = async (request, schema, classify) =>
    sent.length === 0
      ? (sent.push(request), fail('not_found', 'The CRM has no such record.'))
      : http.json(request, schema, classify);
  return { http: { ...http, json }, sent };
}

/** An HTTP client that refuses every request for lack of permission. */
function refusing() {
  const sent: HttpRequest[] = [];
  const json: HttpClient['json'] = async (request) => {
    sent.push(request);
    return fail('permission_denied', 'The granted access does not allow this.');
  };
  return { http: { ...fakeHttp([]).http, json }, sent };
}

describe('userOf', () => {
  it('maps an owner to a user', () => {
    expect(userOf(person)).toEqual({
      id: '41',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      customFields: {},
      name: 'Ada Example',
      firstName: 'Ada',
      lastName: 'Example',
      email: 'ada@example.com',
      status: 'active',
    });
  });

  it('names a deactivated owner without a name by email, then by id', () => {
    const archived = { ...person, firstName: '', lastName: ' ', archived: true };
    expect(userOf(archived)).toMatchObject({ name: 'ada@example.com', status: 'archived' });
    expect(userOf(archived)).not.toHaveProperty('firstName');
    const { email: _email, ...bare } = archived;
    expect(userOf(bare).name).toBe('41');
  });
});

describe('user list', () => {
  it('asks for active owners 100 at a time at most, leaves out queues, and returns the next cursor', async () => {
    const { http, sent } = fakeHttp([{ results: [person, queue], paging: { next: { after: '42' } } }, { results: [] }]);
    const first = await handlers().list(context(http), ListQuery.parse({ pageSize: 500 }));
    expect(sent[0]).toMatchObject({ method: 'GET', url: ownersUrl, query: { limit: '100' } });
    expect(sent[0]?.query).not.toHaveProperty('archived');
    expect(first.ok && first.value.items.map(({ id }) => id)).toEqual(['41']);
    const cursor = first.ok ? first.value.nextCursor : undefined;
    const second = await handlers().list(context(http), ListQuery.parse(cursor ? { cursor } : {}));
    expect(sent[1]?.query).toMatchObject({ after: '42' });
    expect(second.ok && second.value.nextCursor).toBeUndefined();
  });

  it('goes on to the deactivated owners after the active ones when archived records are asked for', async () => {
    const archived = { ...person, id: '43', archived: true };
    const { http, sent } = fakeHttp([{ results: [person] }, { results: [archived] }]);
    const first = await handlers().list(context(http), ListQuery.parse({ includeArchived: true }));
    const cursor = first.ok ? first.value.nextCursor : undefined;
    expect(cursor).toBeDefined();
    const query = ListQuery.parse({ includeArchived: true, ...(cursor ? { cursor } : {}) });
    const second = await handlers().list(context(http), query);
    expect(sent[1]?.query).toMatchObject({ archived: 'true' });
    expect(sent[1]?.query).not.toHaveProperty('after');
    expect(second.ok && second.value.items.map(({ status }) => status)).toEqual(['archived']);
    expect(second.ok && second.value.nextCursor).toBeUndefined();
  });

  it('refuses a cursor it did not make and sends nothing', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await handlers().list(context(http), ListQuery.parse({ cursor: 'not-ours' }));
    expect([got.ok, sent]).toEqual([false, []]);
  });
});

describe('user get', () => {
  it('reads an active owner by id', async () => {
    const { http, sent } = fakeHttp([person]);
    const got = await handlers().get(context(http), RemoteId.parse('41'), {});
    expect(sent[0]).toMatchObject({ method: 'GET', url: `${ownersUrl}/41` });
    expect(got.ok && got.value.name).toBe('Ada Example');
  });

  it('looks among the deactivated owners when no active owner has the id', async () => {
    const { http, sent } = notFoundFirst({ ...person, archived: true });
    const got = await handlers().get(context(http), RemoteId.parse('41'), {});
    expect(sent[1]).toMatchObject({ url: `${ownersUrl}/41`, query: { archived: 'true' } });
    expect(got.ok && got.value.status).toBe('archived');
  });

  it('returns not found for a queue, and for an id HubSpot cannot have without asking', async () => {
    const { http, sent } = fakeHttp([queue]);
    const forQueue = await handlers().get(context(http), RemoteId.parse('42'), {});
    expect(forQueue.ok || forQueue.error.code).toBe('not_found');
    const forName = await handlers().get(context(http), RemoteId.parse('ada'), {});
    expect(forName.ok || forName.error.code).toBe('not_found');
    expect(sent).toHaveLength(1);
  });
});

describe('user search', () => {
  it('asks for the email in lower case and keeps only people with the same address', async () => {
    const other = { ...person, id: '44', email: 'ada@example.com.au' };
    const { http, sent } = fakeHttp([{ results: [person, other, { ...queue, email: 'ada@example.com' }] }]);
    const query = SearchQuery.parse({ field: 'email', value: ' Ada@Example.com' });
    const got = await handlers().search(context(http), query);
    expect(sent[0]).toMatchObject({ url: ownersUrl, query: { email: 'ada@example.com', limit: '100' } });
    expect(got.ok && got.value.items.map(({ id }) => id)).toEqual(['41']);
  });

  it('goes on from a cursor and refuses a cursor it did not make', async () => {
    const { http, sent } = fakeHttp([{ results: [], paging: { next: { after: '50' } } }, { results: [] }]);
    const query = { field: 'email', value: 'ada@example.com' };
    const first = await handlers().search(context(http), SearchQuery.parse(query));
    const cursor = first.ok ? first.value.nextCursor : undefined;
    const second = await handlers().search(
      context(http),
      SearchQuery.parse({ ...query, ...(cursor ? { cursor } : {}) }),
    );
    expect(sent[1]?.query).toMatchObject({ after: '50' });
    expect(second.ok && second.value.nextCursor).toBeUndefined();
    const bad = await handlers().search(context(http), SearchQuery.parse({ ...query, cursor: 'not-ours' }));
    expect([bad.ok, sent.length]).toEqual([false, 2]);
  });
});

describe('a refusal from HubSpot', () => {
  it('comes back as it is, and get does not go on to the deactivated owners', async () => {
    const { http, sent } = refusing();
    const results = [
      await handlers().list(context(http), ListQuery.parse({})),
      await handlers().get(context(http), RemoteId.parse('41'), {}),
      await handlers().search(context(http), SearchQuery.parse({ field: 'email', value: 'ada@example.com' })),
    ];
    expect(results.map((got) => got.ok || got.error.code)).toEqual(Array(3).fill('permission_denied'));
    expect(sent).toHaveLength(3);
  });
});
