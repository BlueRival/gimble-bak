import { FieldDefinition, Instant, RemoteId, TaskCreate, TaskUpdate } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { tasks } from '../../src/task.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'task',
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
  define('Status', 'text', { unifiedField: 'taskStatus' }),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'USD' }) }),
};
const id = RemoteId.parse('00T000000000001AAA');
const contact = '003000000000001AAA';
const record = { Id: id, Subject: 'Send the quote', Status: 'Not Started', IsClosed: false };
const one = (row: object) => ({ totalSize: 1, done: true, records: [row] });
const none = { totalSize: 0, done: true, records: [] };
const filter = "(TaskSubtype = null OR TaskSubtype != 'Call')";
const select = 'SELECT Id, Subject, Status, Owner.Type, Who.Type, What.Type FROM Task';
const statusQuery = 'SELECT ApiName, IsClosed, IsDefault FROM TaskStatus ORDER BY SortOrder';
const statuses = {
  totalSize: 2,
  done: true,
  records: [
    { ApiName: 'Not Started', IsClosed: false, IsDefault: true },
    { ApiName: 'Completed', IsClosed: true, IsDefault: false },
  ],
};
const created = TaskCreate.parse({
  subject: 'Send the quote',
  done: false,
  links: [{ objectType: 'contact', id: contact }],
});
const isTask = one({ Id: id });

describe('tasks', () => {
  it('lists the tasks that are not calls, from a moment on', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await tasks.list?.(callContext(http, cache), {
      modifiedSince: Instant.parse('2026-01-01T00:00:00.000Z'),
    });
    expect(sent[0]?.query).toEqual({
      q: `${select} WHERE ${filter} AND SystemModstamp >= 2026-01-01T00:00:00Z ORDER BY Id`,
    });
    expect(got).toMatchObject({ ok: true, value: { items: [{ subject: 'Send the quote', done: false }] } });
  });

  it('lists every task that is not a call', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    await tasks.list?.(callContext(http, cache), {});
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE ${filter} ORDER BY Id` });
  });

  it('reads one task, and finds no task for a call', async () => {
    const { http, sent } = fakeHttp([one(record), none]);
    const ctx = callContext(http, cache);
    expect(await tasks.get?.(ctx, id, {})).toMatchObject({ ok: true, value: { taskStatus: 'Not Started' } });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Id = '${id}' AND ${filter}` });
    expect(await tasks.get?.(ctx, id, {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });

  it('creates a task with the status that agrees with done', async () => {
    const { http, sent } = fakeHttp([statuses, { id }, one(record)]);
    const got = await tasks.create?.(callContext(http, cache), created);
    expect(sent[0]?.query).toEqual({ q: statusQuery });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: { Subject: 'Send the quote', Status: 'Not Started', WhoId: contact, WhatId: null },
    });
    expect(got).toMatchObject({ ok: true, value: { id } });
  });

  it('refuses a task whose status does not agree with done, before it writes', async () => {
    const { http, sent } = fakeHttp([statuses]);
    const got = await tasks.create?.(callContext(http, cache), { ...created, done: true, taskStatus: 'Not Started' });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'taskStatus' }] } });
    expect(sent).toHaveLength(1);
  });

  it('updates a task without reading the statuses when done does not change', async () => {
    const { http, sent } = fakeHttp([isTask, {}, one(record)]);
    const got = await tasks.update?.(callContext(http, cache), id, {
      changes: TaskUpdate.parse({ subject: 'Call back' }),
      options: {},
    });
    expect(sent[0]?.query).toEqual({ q: `SELECT Id FROM Task WHERE Id = '${id}' AND ${filter}` });
    expect(sent[1]).toMatchObject({ method: 'PATCH', body: { kind: 'json', value: { Subject: 'Call back' } } });
    expect(got).toMatchObject({ ok: true });
  });

  it('reopens a task with the default open status, and empties the fields to clear', async () => {
    const { http, sent } = fakeHttp([statuses, isTask, {}, one(record)]);
    const changes = TaskUpdate.parse({ done: false });
    await tasks.update?.(callContext(http, cache), id, { changes, options: { clear: ['subject'] } });
    expect(sent[2]?.body).toEqual({ kind: 'json', value: { Subject: null, Status: 'Not Started' } });
  });

  it('does not change or delete a call, or a task with a bad id', async () => {
    const { http, sent } = fakeHttp([none, none]);
    const ctx = callContext(http, cache);
    const edit = { changes: TaskUpdate.parse({ subject: 'x' }), options: {} };
    expect(await tasks.update?.(ctx, id, edit)).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(await tasks.delete?.(ctx, id, {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(await tasks.delete?.(ctx, RemoteId.parse('x'), {})).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(sent).toHaveLength(2);
  });

  it('gives the error of a failed read of the statuses or of the check', async () => {
    const { http } = fakeHttp([{}, {}, {}]);
    const ctx = callContext(http, cache);
    const reopen = { changes: TaskUpdate.parse({ done: false }), options: {} };
    expect(await tasks.create?.(ctx, created)).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(await tasks.update?.(ctx, id, reopen)).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(await tasks.delete?.(ctx, id, {})).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });

  it('deletes a task', async () => {
    const { http, sent } = fakeHttp([isTask, {}]);
    expect(await tasks.delete?.(callContext(http, cache), id, {})).toEqual({ ok: true, value: undefined });
    expect(sent[1]?.method).toBe('DELETE');
  });
});
