import { CallCreate, FieldDefinition, Instant, RemoteId } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { calls } from '../../src/call.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'call',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Subject', 'text', { unifiedField: 'subject' }),
  define('ActivityDate', 'date', { unifiedField: 'at' }),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'USD' }) }),
};
const id = RemoteId.parse('00T000000000002AAA');
const contact = '003000000000001AAA';
const record = { Id: id, Subject: 'Call about the renewal', ActivityDate: '2026-03-04' };
const one = (row: object) => ({ totalSize: 1, done: true, records: [row] });
const none = { totalSize: 0, done: true, records: [] };
const filter = "TaskSubtype = 'Call'";
const select = 'SELECT Id, Subject, ActivityDate, Owner.Type, Who.Type, What.Type FROM Task';
const statusQuery = 'SELECT ApiName, IsClosed, IsDefault FROM TaskStatus ORDER BY SortOrder';
const statuses = (closed: readonly object[]) => ({
  totalSize: 1 + closed.length,
  done: true,
  records: [{ ApiName: 'Not Started', IsClosed: false, IsDefault: true }, ...closed],
});
const completed = { ApiName: 'Completed', IsClosed: true, IsDefault: false };
const created = CallCreate.parse({
  subject: 'Call about the renewal',
  at: '2026-03-04T00:00:00Z',
  links: [{ objectType: 'contact', id: contact }],
});

describe('calls', () => {
  it('lists the task rows that are calls, from a moment on', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await calls.list?.(callContext(http, cache), {
      modifiedSince: Instant.parse('2026-01-01T00:00:00.000Z'),
    });
    expect(sent[0]?.query).toEqual({
      q: `${select} WHERE ${filter} AND SystemModstamp >= 2026-01-01T00:00:00Z ORDER BY Id`,
    });
    expect(got).toMatchObject({ ok: true, value: { items: [{ at: '2026-03-04T00:00:00.000Z' }] } });
  });

  it('reads one call, and finds no call for a task', async () => {
    const { http, sent } = fakeHttp([one(record), none]);
    const ctx = callContext(http, cache);
    expect(await calls.get?.(ctx, id, {})).toMatchObject({ ok: true, value: { subject: 'Call about the renewal' } });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Id = '${id}' AND ${filter}` });
    expect(await calls.get?.(ctx, id, {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });

  it('creates a call as a closed task of the call subtype, with the default closed status', async () => {
    const closed = [completed, { ApiName: 'Done', IsClosed: true, IsDefault: true }];
    const { http, sent } = fakeHttp([statuses(closed), { id }, one(record)]);
    const got = await calls.create?.(callContext(http, cache), created);
    expect(sent[0]?.query).toEqual({ q: statusQuery });
    expect(sent[1]).toMatchObject({ method: 'POST', url: expect.stringMatching(/\/sobjects\/Task$/u) });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: {
        Subject: 'Call about the renewal',
        ActivityDate: '2026-03-04',
        TaskSubtype: 'Call',
        Status: 'Done',
        WhoId: contact,
        WhatId: null,
      },
    });
    expect(got).toMatchObject({ ok: true, value: { id } });
  });

  it('takes the first closed status when none is the default', async () => {
    const { http, sent } = fakeHttp([statuses([completed]), { id }, one(record)]);
    await calls.create?.(callContext(http, cache), created);
    expect(sent[1]?.body).toMatchObject({ value: { Status: 'Completed' } });
  });

  it('refuses a call when the account has no closed status, before it writes', async () => {
    const { http, sent } = fakeHttp([statuses([])]);
    const got = await calls.create?.(callContext(http, cache), created);
    expect(got).toMatchObject({ ok: false, error: { code: 'rejected' } });
    expect(sent).toHaveLength(1);
  });

  it('gives back a failed read of the statuses', async () => {
    const { http } = fakeHttp([{ wrong: true }]);
    expect(await calls.create?.(callContext(http, cache), created)).toMatchObject({ ok: false });
  });

  it('updates a call after checking it is one, and empties the fields to clear', async () => {
    const { http, sent } = fakeHttp([one({ Id: id }), {}, one(record)]);
    const got = await calls.update?.(callContext(http, cache), id, {
      changes: { subject: 'Call back' },
      options: { clear: ['at'] },
    });
    expect(sent[0]?.query).toEqual({ q: `SELECT Id FROM Task WHERE Id = '${id}' AND ${filter}` });
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { ActivityDate: null, Subject: 'Call back' } });
    expect(got).toMatchObject({ ok: true });
  });

  it('updates nothing and deletes nothing for a task that is not a call', async () => {
    const { http, sent } = fakeHttp([none, none]);
    const ctx = callContext(http, cache);
    const update = await calls.update?.(ctx, id, { changes: { subject: 'x' }, options: {} });
    expect(update).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(await calls.delete?.(ctx, id, {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(2);
  });
});
