import { describe, expect, it } from 'vitest';
import { FieldDefinition, RemoteId } from '@gimble/server';
import { type CallContext, type FieldCache, type HttpClient, TenantSettings } from '@gimble/server/connector';
import { contacts } from '../../src/contact.js';
import { callContext, fakeHttp } from './http.js';

const color = 'c'.repeat(40);
const cache: FieldCache = {
  definitions: async () => ({
    ok: true,
    value: [
      FieldDefinition.parse({
        objectType: 'contact',
        key: color,
        label: 'Color',
        type: 'text',
        custom: true,
        required: false,
        readOnly: false,
      }),
    ],
  }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};
const person = (id: number, changes: object = {}) => ({
  id,
  name: `Ann ${id}`,
  first_name: 'Ann',
  last_name: String(id),
  owner_id: 1,
  org_id: 5,
  add_time: '2026-01-01T00:00:00Z',
  update_time: '2026-01-02T00:00:00Z',
  emails: [{ value: `ann${id}@example.com`, primary: true, label: 'work' }],
  phones: [{ value: '+1 (555) 010-0001', primary: true, label: 'home' }],
  custom_fields: { [color]: 'Blue' },
  ...changes,
});
const page = (items: readonly object[], next: string | null = null) => ({
  success: true,
  data: items,
  additional_data: { next_cursor: next },
});
const context = (bodies: readonly object[]) => {
  const { http, sent } = fakeHttp(bodies);
  return { ctx: callContext(http, cache), sent };
};
const base = 'https://api.pipedrive.com/api/v2/persons';

describe('contacts: reading', () => {
  it('reads one person from version 2', async () => {
    const { ctx, sent } = context([{ success: true, data: person(1) }]);
    const got = await contacts.get?.(ctx, RemoteId.parse('1'), {});
    expect(sent[0]).toMatchObject({ method: 'GET', url: `${base}/1`, operation: 'contact.get', retrySafe: true });
    expect(got?.ok && got.value).toMatchObject({
      id: '1',
      name: 'Ann 1',
      companyId: '5',
      emails: [{ address: 'ann1@example.com', kind: 'work', primary: true }],
      customFields: { [color]: { value: 'Blue' } },
    });
  });

  it('lists persons by id and passes the page marker on', async () => {
    const { ctx, sent } = context([page([person(1), person(2)], 'next-1')]);
    const got = await contacts.list?.(ctx, { pageSize: 2 });
    expect(sent[0]).toMatchObject({ url: base, operation: 'contact.list' });
    expect(sent[0]?.query).toEqual({ limit: '2', sort_by: 'id', sort_direction: 'asc' });
    expect(got?.ok && got.value).toMatchObject({ items: [{ id: '1' }, { id: '2' }], nextCursor: 'next-1' });
  });
});

describe('contacts: writing', () => {
  it('creates with both name parts, an empty one for the part not given', async () => {
    const { ctx, sent } = context([{ success: true, data: person(9) }]);
    const got = await contacts.create?.(ctx, {
      lastName: 'Example',
      companyId: RemoteId.parse('5'),
      emails: [{ address: 'ann@example.com', kind: 'personal', primary: true }],
    });
    expect(sent[0]).toMatchObject({ method: 'POST', url: base, operation: 'contact.create', retrySafe: false });
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: {
        first_name: '',
        last_name: 'Example',
        org_id: 5,
        emails: [{ value: 'ann@example.com', primary: true, label: 'home' }],
      },
    });
    expect(got?.ok && got.value.id).toBe('9');
  });

  it('updates only the name part given, so Pipedrive keeps the other', async () => {
    const { ctx, sent } = context([{ success: true, data: person(4) }]);
    const changes = { firstName: 'Bea' };
    const got = await contacts.update?.(ctx, RemoteId.parse('4'), { changes, options: { clear: ['companyId'] } });
    expect(sent[0]).toMatchObject({ method: 'PATCH', url: `${base}/4`, operation: 'contact.update' });
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { org_id: null, first_name: 'Bea' } });
    expect(got?.ok).toBe(true);
  });

  it('deletes with a DELETE', async () => {
    const { ctx, sent } = context([{ success: true, data: { id: 4 } }]);
    const got = await contacts.delete?.(ctx, RemoteId.parse('4'), {});
    expect(sent[0]).toMatchObject({ method: 'DELETE', url: `${base}/4`, operation: 'contact.delete' });
    expect(got).toEqual({ ok: true, value: undefined });
  });
});

describe('contacts: search', () => {
  const hit = (id: number, item: object) => ({ result_score: 1, item: { id, type: 'person', ...item } });
  const found = (items: readonly object[], next: string | null = null) => ({
    success: true,
    data: { items },
    additional_data: { next_cursor: next },
  });

  it('searches emails exactly, then reads the persons whose email matches', async () => {
    const hits = [hit(1, { emails: ['ANN@example.com '] }), hit(2, { emails: ['ann@example.com.au'] })];
    const { ctx, sent } = context([found(hits, 'more'), page([person(1)])]);
    const got = await contacts.search?.(ctx, { field: 'email', value: 'Ann@Example.com', pageSize: 150 });
    expect(sent[0]).toMatchObject({ url: `${base}/search`, operation: 'contact.search' });
    expect(sent[0]?.query).toEqual({ term: 'Ann@Example.com', fields: 'email', exact_match: 'true', limit: '100' });
    expect(sent[1]?.query).toEqual({ ids: '1' });
    expect(got?.ok && got.value).toMatchObject({ items: [{ id: '1' }], nextCursor: 'more' });
  });

  it('matches phones by their digits', async () => {
    const hits = [hit(1, { phones: ['555-010-0001'] }), hit(2, { phones: ['555 010 0002'] }), hit(3, {})];
    const { ctx, sent } = context([found(hits), page([person(1)])]);
    await contacts.search?.(ctx, { field: 'phone', value: '(555) 010 0001' });
    expect(sent[0]?.query).toMatchObject({ fields: 'phone', term: '(555) 010 0001' });
    expect(sent[1]?.query).toEqual({ ids: '1' });
  });

  it('matches names exactly, case included', async () => {
    const hits = [hit(1, { name: ' Ann Example ' }), hit(2, { name: 'ann example' }), hit(3, { name: null })];
    const { ctx, sent } = context([found(hits), page([person(1)])]);
    await contacts.search?.(ctx, { field: 'name', value: 'Ann Example', cursor: 'c1' });
    expect(sent[0]?.query).toMatchObject({ fields: 'name', cursor: 'c1' });
    expect(sent[1]?.query).toEqual({ ids: '1' });
  });

  it('makes one call when nothing matches, and refuses fields it cannot search', async () => {
    const { ctx, sent } = context([found([hit(2, { emails: ['bea@example.com'] }), hit(3, {})])]);
    const got = await contacts.search?.(ctx, { field: 'email', value: 'ann@example.com' });
    expect(sent.length).toBe(1);
    expect(got).toEqual({ ok: true, value: { items: [] } });
    const domain = await contacts.search?.(ctx, { field: 'domain', value: 'example.com' });
    expect(domain).toMatchObject({ ok: false, error: { code: 'unsupported' } });
  });
});

describe('contacts: answers with no data', () => {
  it('reads a search with no data, and persons no longer there, as empty', async () => {
    const empty = { success: true, data: null, additional_data: { next_cursor: null } };
    const none = await contacts.search?.(context([empty]).ctx, { field: 'name', value: 'Ann' });
    expect(none).toEqual({ ok: true, value: { items: [] } });
    const gone = context([{ ...empty, data: { items: [{ item: { id: 1, name: 'Ann' } }] } }, empty]);
    expect(await contacts.search?.(gone.ctx, { field: 'name', value: 'Ann' })).toEqual({
      ok: true,
      value: { items: [] },
    });
    expect(gone.sent[1]?.query).toEqual({ ids: '1' });
  });
});

describe('contacts: failures', () => {
  const id = RemoteId.parse('4');
  const calls = {
    get: (ctx: CallContext) => contacts.get?.(ctx, id, {}),
    create: (ctx: CallContext) => contacts.create?.(ctx, { firstName: 'Ann' }),
    search: (ctx: CallContext) => contacts.search?.(ctx, { field: 'name', value: 'Ann' }),
  };

  it.each(Object.entries(calls))('passes on a response it cannot read in %s', async (_name, call) => {
    const { http } = fakeHttp([]);
    expect(await call(callContext(http, cache))).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });

  it('passes on a refused delete', async () => {
    const refused = { ok: false, error: { code: 'not_found', message: 'gone', retryable: false } } as const;
    const http: HttpClient = { json: async () => refused, text: async () => refused };
    expect(await contacts.delete?.(callContext(http, cache), id, {})).toEqual(refused);
  });

  it('refuses an owner id Pipedrive cannot take, without a call', async () => {
    const { ctx, sent } = context([]);
    const got = await contacts.update?.(ctx, id, { changes: { ownerId: RemoteId.parse('x') }, options: {} });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(sent).toEqual([]);
  });
});
