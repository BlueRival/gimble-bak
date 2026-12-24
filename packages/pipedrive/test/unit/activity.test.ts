import { describe, expect, it } from 'vitest';
import { Instant, RemoteId } from '@gimble/server';
import type { CallContext, FieldCache, HttpClient } from '@gimble/server/connector';
import { calls, meetings, tasks } from '../../src/activity.js';
import { callContext, fakeHttp } from './http.js';

const activity = (id: number, type: string, changes: object = {}) => ({
  id,
  subject: `Activity ${id}`,
  type,
  owner_id: 1,
  org_id: 3,
  add_time: '2026-01-01T00:00:00Z',
  update_time: '2026-01-02T00:00:00Z',
  due_date: '2026-02-03',
  due_time: '15:00:00',
  duration: '00:30:00',
  done: false,
  is_deleted: false,
  ...changes,
});
const one = (data: object) => ({ success: true, data });
const page = (items: readonly object[], next: string | null = null) => ({
  success: true,
  data: items,
  additional_data: { next_cursor: next },
});
const context = (bodies: readonly object[]) => {
  const { http, sent } = fakeHttp(bodies);
  return { ctx: callContext(http), sent };
};
const base = 'https://api.pipedrive.com/api/v2/activities';
const id = RemoteId.parse('5');
const links = [{ objectType: 'company', id: RemoteId.parse('3') }] as const;

describe('activities: listing', () => {
  it('lists every activity with its attendees and keeps only those of its own kind', async () => {
    const { ctx, sent } = context([page([activity(1, 'call'), activity(2, 'meeting'), activity(3, 'lunch')], 'c2')]);
    const got = await tasks.list?.(ctx, { pageSize: 5 });
    expect(sent[0]).toMatchObject({
      url: base,
      operation: 'task.list',
      query: { limit: '5', sort_by: 'id', include_fields: 'attendees' },
    });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: '3' }], nextCursor: 'c2' } });
  });

  it('lists changes oldest first, leaving out deleted ones and those changed before the moment asked for', async () => {
    const old = activity(4, 'call', { update_time: '2026-01-01T00:00:00Z' });
    const deleted = activity(6, 'call', { is_deleted: true });
    const { ctx, sent } = context([page([old, activity(5, 'call'), deleted])]);
    const got = await calls.list?.(ctx, { modifiedSince: Instant.parse('2026-01-01T00:00:00.500Z') });
    expect(sent[0]?.query).toMatchObject({ sort_by: 'update_time', updated_since: '2026-01-01T00:00:00Z' });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: '5' }] } });
  });

  it('passes on a failed list', async () => {
    const { ctx } = context([{ success: true }]);
    expect(await meetings.list?.(ctx, {})).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });
});

describe('activities: reading one', () => {
  it('reads an activity of its own kind with its attendees', async () => {
    const { ctx, sent } = context([one(activity(5, 'meeting'))]);
    const got = await meetings.get?.(ctx, id, {});
    expect(sent[0]).toMatchObject({
      url: `${base}/5`,
      operation: 'meeting.get',
      query: { include_fields: 'attendees' },
    });
    expect(got).toMatchObject({ ok: true, value: { id: '5', startAt: '2026-02-03T15:00:00Z' } });
  });

  it('does not find an activity of another kind, a deleted one, or an id Pipedrive cannot hold', async () => {
    expect(await tasks.get?.(context([one(activity(5, 'call'))]).ctx, id, {})).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(await calls.get?.(context([one(activity(5, 'call', { is_deleted: true }))]).ctx, id, {})).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    const { ctx, sent } = context([]);
    expect(await calls.get?.(ctx, RemoteId.parse('x'), {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(0);
  });

  it('keeps only the custom fields asked for', async () => {
    const { ctx } = context([one(activity(5, 'call'))]);
    const got = await calls.get?.(ctx, id, { fields: [] });
    expect(got).toMatchObject({ ok: true, value: { customFields: {} } });
  });
});

describe('activities: writing', () => {
  it('creates an activity of its own type', async () => {
    const { ctx, sent } = context([one(activity(5, 'task'))]);
    const got = await tasks.create?.(ctx, { links, done: false, subject: 'Hi' });
    expect(sent[0]).toMatchObject({
      url: base,
      method: 'POST',
      operation: 'task.create',
      retrySafe: false,
      body: { kind: 'json', value: { type: 'task', subject: 'Hi', done: false, org_id: 3 } },
    });
    expect(got).toMatchObject({ ok: true, value: { id: '5' } });
  });

  it('refuses a create the mapping cannot send, before any request', async () => {
    const { ctx, sent } = context([]);
    const got = await calls.create?.(ctx, { links, at: Instant.parse('2026-02-03T09:05:00Z'), durationSeconds: 61 });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(sent).toHaveLength(0);
  });

  it('reads the activity first, then updates it from what it is', async () => {
    const { ctx, sent } = context([
      one(activity(5, 'meeting')),
      one(activity(5, 'meeting', { due_date: '2026-02-04' })),
    ]);
    const startAt = Instant.parse('2026-02-04T15:00:00Z');
    const got = await meetings.update?.(ctx, id, { changes: { startAt }, options: {} });
    expect(sent[1]).toMatchObject({
      url: `${base}/5`,
      method: 'PATCH',
      operation: 'meeting.update',
      body: { value: { due_date: '2026-02-04', due_time: '15:00', duration: '0:30' } },
    });
    expect(got).toMatchObject({ ok: true, value: { startAt: '2026-02-04T15:00:00Z' } });
  });

  it('does not update an activity of another kind', async () => {
    const { ctx, sent } = context([one(activity(5, 'meeting'))]);
    const got = await tasks.update?.(ctx, id, { changes: { done: true }, options: {} });
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(1);
  });

  it('empties the fields named in clear', async () => {
    const { ctx, sent } = context([one(activity(5, 'call')), one(activity(5, 'call'))]);
    await calls.update?.(ctx, id, { changes: {}, options: { clear: ['subject'] } });
    expect(sent[1]).toMatchObject({ body: { value: { subject: null } } });
  });

  it('deletes an activity of its own kind, and not one of another kind', async () => {
    const { ctx, sent } = context([one(activity(5, 'call')), { success: true }]);
    expect(await calls.delete?.(ctx, id, {})).toEqual({ ok: true, value: undefined });
    expect(sent[1]).toMatchObject({ url: `${base}/5`, method: 'DELETE', operation: 'call.delete' });
    const other = context([one(activity(5, 'call'))]);
    expect(await meetings.delete?.(other.ctx, id, {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(other.sent).toHaveLength(1);
  });
});

describe('activities: failures', () => {
  const down = { ok: false, error: { code: 'unavailable', message: 'down', retryable: true } } as const;
  const noFields: FieldCache = { definitions: async () => down, settings: async () => down };
  const calls5 = {
    list: (ctx: CallContext) => tasks.list?.(ctx, {}),
    get: (ctx: CallContext) => tasks.get?.(ctx, id, {}),
    create: (ctx: CallContext) => tasks.create?.(ctx, { links, done: false }),
  };

  it.each(Object.entries(calls5))('passes on a field cache failure in %s, before any request', async (_name, call) => {
    const { http, sent } = fakeHttp([]);
    expect(await call(callContext(http, noFields))).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(sent).toHaveLength(0);
  });

  it('reads a list with no data as an empty page', async () => {
    const { ctx } = context([{ success: true, data: null, additional_data: { next_cursor: null } }]);
    expect(await tasks.list?.(ctx, {})).toMatchObject({ ok: true, value: { items: [] } });
  });

  it('passes on a write Pipedrive refuses', async () => {
    const { ctx } = context([one(activity(5, 'task')), { success: false }]);
    const got = await tasks.update?.(ctx, id, { changes: { done: true }, options: {} });
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });

  it('passes on a delete that fails', async () => {
    const { http } = fakeHttp([one(activity(5, 'task'))]);
    const failing: HttpClient = { json: http.json, text: async () => down };
    expect(await tasks.delete?.(callContext(failing), id, {})).toEqual(down);
  });
});
