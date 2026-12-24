import { describe, expect, it } from 'vitest';
import { Instant, RemoteId } from '@gimble/server';
import { deals } from '../../src/deal.js';
import { callContext, fakeHttp } from './http.js';

const deal = (id: number, changes: object = {}) => ({
  id,
  title: `Deal ${id}`,
  owner_id: 1,
  person_id: 2,
  org_id: 3,
  pipeline_id: 1,
  stage_id: 4,
  value: 10,
  currency: 'USD',
  status: 'open',
  is_archived: false,
  add_time: '2026-01-01T00:00:00Z',
  update_time: '2026-01-02T00:00:00Z',
  ...changes,
});
const page = (items: readonly object[], next: string | null = null) => ({
  success: true,
  data: items,
  additional_data: { next_cursor: next },
});
const context = (bodies: readonly object[]) => {
  const { http, sent } = fakeHttp(bodies);
  return { ctx: callContext(http), sent };
};
const base = 'https://api.pipedrive.com/api/v2/deals';

describe('deals: listing', () => {
  it('lists the deals that are not archived, and stops there when archived ones are not asked for', async () => {
    const { ctx, sent } = context([page([deal(1)])]);
    const got = await deals.list?.(ctx, { pageSize: 5 });
    expect(sent[0]).toMatchObject({ url: base, operation: 'deal.list', query: { limit: '5', sort_by: 'id' } });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: '1', outcome: 'open', status: 'active' }] } });
    expect(got?.ok && got.value.nextCursor).toBeUndefined();
  });

  it('keeps the cursor of the vendor while there are more deals that are not archived', async () => {
    const { ctx } = context([page([deal(1)], 'c2')]);
    const got = await deals.list?.(ctx, { includeArchived: true });
    expect(got?.ok && got.value.nextCursor).toBe('c2');
  });

  it('moves on to the archived deals after the last page of the others', async () => {
    const { ctx } = context([page([deal(1)])]);
    const got = await deals.list?.(ctx, { includeArchived: true });
    expect(got?.ok && got.value.nextCursor).toBe('archived:');
  });

  it('lists the archived deals from their own endpoint, with the same query', async () => {
    const { ctx, sent } = context([page([deal(9, { is_archived: true, status: 'won' })], 'c3')]);
    const query = { includeArchived: true, modifiedSince: Instant.parse('2026-01-01T00:00:00Z'), cursor: 'archived:' };
    const got = await deals.list?.(ctx, query);
    expect(sent[0]).toMatchObject({
      url: `${base}/archived`,
      operation: 'deal.list',
      query: { sort_by: 'update_time' },
    });
    expect(sent[0]?.query).not.toHaveProperty('cursor');
    expect(got).toMatchObject({
      ok: true,
      value: { items: [{ id: '9', status: 'archived', outcome: 'won' }], nextCursor: 'archived:c3' },
    });
  });

  it('passes the vendor cursor of a later archived page, and ends after the last one', async () => {
    const { ctx, sent } = context([page([deal(10, { is_archived: true })])]);
    const got = await deals.list?.(ctx, { includeArchived: true, cursor: 'archived:c3' });
    expect(sent[0]?.query).toMatchObject({ cursor: 'c3' });
    expect(got?.ok && got.value.nextCursor).toBeUndefined();
  });

  it('passes on a failed read of the archived deals', async () => {
    const { ctx } = context([{ success: true }]);
    const got = await deals.list?.(ctx, { includeArchived: true, cursor: 'archived:' });
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });

  it('reads a deal without a pipeline as a response it cannot use', async () => {
    const { ctx } = context([{ success: true, data: deal(1, { pipeline_id: null }) }]);
    const got = await deals.get?.(ctx, RemoteId.parse('1'), {});
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });
});

describe('deals: listing deleted deals', () => {
  const since = Instant.parse('2026-01-01T00:00:00Z');

  it('lists the deleted deals by id, every one of the last 30 days, then moves on to the archived ones', async () => {
    const { ctx, sent } = context([page([deal(5, { status: 'deleted' })])]);
    const got = await deals.listDeleted?.(ctx, { since });
    expect(sent[0]).toMatchObject({ url: base, operation: 'deal.list_deleted' });
    expect(sent[0]?.query).toEqual({ status: 'deleted', limit: '500', sort_by: 'id', sort_direction: 'asc' });
    expect(got).toEqual({ ok: true, value: { items: [{ id: '5' }], nextCursor: 'archived:' } });
  });

  it('keeps the cursor of the vendor while there are more deleted deals that are not archived', async () => {
    const { ctx, sent } = context([page([deal(5)], 'c2')]);
    const got = await deals.listDeleted?.(ctx, { since, cursor: 'c1' });
    expect(sent[0]?.query).toMatchObject({ cursor: 'c1' });
    expect(got?.ok && got.value.nextCursor).toBe('c2');
  });

  it('lists the deleted archived deals, and ends after their last page, which can hold none', async () => {
    const { ctx, sent } = context([page([deal(6)], 'c3'), { success: true, data: null, additional_data: null }]);
    const first = await deals.listDeleted?.(ctx, { since, cursor: 'archived:' });
    expect(sent[0]).toMatchObject({ url: `${base}/archived`, query: { status: 'deleted' } });
    expect(sent[0]?.query).not.toHaveProperty('cursor');
    expect(first).toEqual({ ok: true, value: { items: [{ id: '6' }], nextCursor: 'archived:c3' } });
    const last = await deals.listDeleted?.(ctx, { since, cursor: 'archived:c3' });
    expect(sent[1]?.query).toMatchObject({ cursor: 'c3' });
    expect(last).toEqual({ ok: true, value: { items: [] } });
  });

  it('passes on a failed read of the deleted deals', async () => {
    const { ctx } = context([{ success: true, data: [{ id: 'x' }] }]);
    const got = await deals.listDeleted?.(ctx, { since });
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });
});

describe('deals: writing', () => {
  it('moves a deal to won without a call that names a stage', async () => {
    const { ctx, sent } = context([{ success: true, data: deal(1, { status: 'won' }) }]);
    const got = await deals.update?.(ctx, RemoteId.parse('1'), {
      changes: { stageId: RemoteId.parse('won:1') },
      options: {},
    });
    expect(sent[0]).toMatchObject({ method: 'PATCH', url: `${base}/1`, body: { value: { status: 'won' } } });
    expect(got).toMatchObject({ ok: true, value: { outcome: 'won', stageId: '4' } });
  });

  it('refuses two contacts before any call', async () => {
    const { ctx, sent } = context([]);
    const changes = { contactIds: [RemoteId.parse('1'), RemoteId.parse('2')] };
    const got = await deals.update?.(ctx, RemoteId.parse('1'), { changes, options: {} });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(sent).toHaveLength(0);
  });

  it('deletes a deal', async () => {
    const { ctx, sent } = context([{ success: true, data: { id: 1 } }]);
    expect(await deals.delete?.(ctx, RemoteId.parse('1'), {})).toEqual({ ok: true, value: undefined });
    expect(sent[0]).toMatchObject({ method: 'DELETE', url: `${base}/1`, operation: 'deal.delete' });
  });
});

describe('the search of deals by name', () => {
  const hit = (id: number, title: string) => ({ item: { id, title } });

  it('searches titles exactly, then reads the deals whose title matches', async () => {
    const found = { data: { items: [hit(1, 'Renewal'), hit(2, 'RENEWAL')] }, additional_data: { next_cursor: 'c2' } };
    const { http, sent } = fakeHttp([
      found,
      { data: [{ id: 1, title: 'Renewal', status: 'open', pipeline_id: 1, stage_id: 3 }] },
    ]);
    const got = await deals.search?.(callContext(http), { field: 'name', value: 'Renewal', cursor: 'c1' });
    const query = { term: 'Renewal', fields: 'title', exact_match: 'true', limit: '100', cursor: 'c1' };
    expect(sent[0]).toMatchObject({ operation: 'deal.search', query });
    expect(sent[1]?.query).toEqual({ ids: '1' });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: '1' }], nextCursor: 'c2' } });
  });

  it('makes one call when nothing matches', async () => {
    const untitled = { data: { items: [{ item: { id: 1 } }] }, additional_data: null };
    const { http, sent } = fakeHttp([{ data: null, additional_data: null }, untitled]);
    const query = { field: 'name', value: 'Renewal', pageSize: 5 } as const;
    const none = { ok: true, value: { items: [] } };
    expect(await deals.search?.(callContext(http), query)).toEqual(none);
    expect(await deals.search?.(callContext(http), query)).toEqual(none);
    expect(sent.map((request) => request.query?.['limit'])).toEqual(['5', '5']);
  });

  it('gives a failure, and refuses another field without a request', async () => {
    const failed = await deals.search?.(callContext(fakeHttp([{ data: 1 }]).http), { field: 'name', value: 'A' });
    expect(failed?.ok === false && failed.error.code).toBe('response_invalid');
    const { http, sent } = fakeHttp([]);
    const refused = await deals.search?.(callContext(http), { field: 'email', value: 'a@example.com' });
    expect([refused?.ok === false && refused.error.code, sent]).toEqual(['unsupported', []]);
  });
});
