import { describe, expect, it } from 'vitest';
import { type CallContext, type HttpClient, TenantSettings } from '@gimble/server/connector';
import { leads, leadFeatures } from '../../src/lead.js';
import { manifest } from '../../src/manifest.js';
import { callContext, fakeHttp } from './http.js';

const first = 'adf21080-0e10-11eb-879b-05d71fb426ec';
const second = 'b1c2d3e4-0e10-11eb-879b-05d71fb426ec';
const v1 = 'https://api.pipedrive.com/api/v1';
const v2 = 'https://api.pipedrive.com/api/v2';

const lead = (id: string, title: string) => ({
  id,
  title,
  owner_id: 77,
  person_id: 601,
  organization_id: null,
  deal_id: null,
  is_archived: false,
  add_time: '2026-01-02T03:04:05.000Z',
  update_time: '2026-02-03T04:05:06.000Z',
});
const person = { id: 601, name: 'Ada Lovelace', first_name: 'Ada', last_name: 'Lovelace', owner_id: 77 };
const one = (data: object) => ({ success: true, data });
const hits = (titles: readonly (readonly [string, string])[], next: string | null = null) => ({
  success: true,
  data: { items: titles.map(([id, title]) => ({ result_score: 1, item: { id, type: 'lead', title } })) },
  additional_data: { next_cursor: next },
});
const persons = { success: true, data: [person], additional_data: { next_cursor: null } };
const run = (bodies: readonly object[]) => {
  const { http, sent } = fakeHttp(bodies);
  return { ctx: callContext(http), sent };
};
const noFields = {
  definitions: async () => ({ ok: true, value: [] }) as const,
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }) as const,
};
const search = (ctx: CallContext, value: string, more: object = {}) =>
  leads.search?.(ctx, { field: 'name', value, ...more });

describe('leads: search', () => {
  it('declares a search by name that the index serves', () => {
    expect(leadFeatures).toMatchObject({ searchFields: ['name'], searchConsistency: 'eventual' });
  });

  it('counts a lead search against the lower search limit', () => {
    const rule = manifest.limits.find(({ operations }) => operations?.includes('lead.search'));
    expect(rule).toMatchObject({ limit: 10, windowMs: 2000 });
  });

  it('searches titles exactly, then reads each lead whose title matches, and the persons in one call', async () => {
    const found = hits(
      [
        [first, 'Big Order'],
        [second, 'Big order'],
      ],
      'c2',
    );
    const { ctx, sent } = run([found, one(lead(first, 'Big Order')), persons]);
    const got = await search(ctx, 'Big Order', { pageSize: 150 });
    expect(got?.ok && got.value.items.map(({ id, name }) => [id, name])).toEqual([[first, 'Big Order']]);
    expect(got?.ok && got.value.nextCursor).toBe('c2');
    expect(sent.map(({ url, operation }) => [url, operation])).toEqual([
      [`${v2}/leads/search`, 'lead.search'],
      [`${v1}/leads/${first}`, 'lead.get'],
      [`${v2}/persons`, 'lead.links'],
    ]);
    expect(sent[0]?.query).toEqual({ term: 'Big Order', fields: 'title', exact_match: 'true', limit: '20' });
  });

  it('asks for a smaller page and passes the cursor on', async () => {
    const { ctx, sent } = run([hits([])]);
    const got = await search(ctx, 'Nobody', { pageSize: 5, cursor: 'c1' });
    expect(got).toEqual({ ok: true, value: { items: [] } });
    expect(sent[0]?.query).toMatchObject({ limit: '5', cursor: 'c1' });
    expect(sent).toHaveLength(1);
  });

  it('reads no lead when the vendor finds nothing', async () => {
    const { ctx, sent } = run([{ success: true, data: null, additional_data: null }]);
    expect(await search(ctx, 'Nobody')).toEqual({ ok: true, value: { items: [] } });
    expect(sent).toHaveLength(1);
  });

  it('refuses fields it cannot search, without a call', async () => {
    const { ctx, sent } = run([]);
    const got = await leads.search?.(ctx, { field: 'email', value: 'ada@example.com' });
    expect(got).toMatchObject({ ok: false, error: { code: 'unsupported' } });
    expect(sent).toHaveLength(0);
  });

  it('leaves out a lead deleted since the index found it', async () => {
    const found = hits([
      [first, 'Big Order'],
      [second, 'Big Order'],
    ]);
    const { http: inner, sent } = fakeHttp([found, one(lead(second, 'Big Order')), persons]);
    const http: HttpClient = {
      ...inner,
      json: async (request, schema, classify) =>
        request.url.endsWith(first)
          ? { ok: false, error: { code: 'not_found', message: 'gone', retryable: false } }
          : inner.json(request, schema, classify),
    };
    const got = await search(callContext(http), 'Big Order');
    expect(got?.ok && got.value.items.map(({ id }) => id)).toEqual([second]);
    expect(sent.map(({ url }) => url)).toEqual([`${v2}/leads/search`, `${v1}/leads/${second}`, `${v2}/persons`]);
  });

  it('leaves out a hit without a title', async () => {
    const found = { success: true, data: { items: [{ item: { id: first, title: null } }] }, additional_data: null };
    const { ctx, sent } = run([found]);
    expect(await search(ctx, 'Big Order')).toEqual({ ok: true, value: { items: [] } });
    expect(sent).toHaveLength(1);
  });

  it('passes on a failed read of the field definitions, before reading a lead', async () => {
    const { http, sent } = fakeHttp([hits([[first, 'Big Order']])]);
    const down = { ok: false, error: { code: 'unavailable', message: 'down', retryable: true } } as const;
    const ctx = callContext(http, { ...noFields, definitions: async () => down });
    expect(await search(ctx, 'Big Order')).toEqual(down);
    expect(sent).toHaveLength(1);
  });

  it.each([
    { at: 'the search', bodies: [{ data: 'x' }] },
    { at: 'a lead', bodies: [hits([[first, 'Big Order']]), { data: 'x' }] },
    { at: 'the persons', bodies: [hits([[first, 'Big Order']]), one(lead(first, 'Big Order')), { data: 'x' }] },
  ])('passes on a failed read of $at', async ({ bodies }) => {
    const { ctx } = run(bodies);
    expect(await search(ctx, 'Big Order')).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });
});
