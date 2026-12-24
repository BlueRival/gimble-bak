import { FieldDefinition, Instant, MeetingCreate, RemoteId } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { meetings } from '../../src/meeting.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'meeting',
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
  define('StartDateTime', 'datetime', { unifiedField: 'startAt' }),
  define('EndDateTime', 'datetime', { unifiedField: 'endAt' }),
  define('IsAllDayEvent', 'boolean', { unifiedField: 'allDay' }),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'USD' }) }),
};
const id = RemoteId.parse('00U000000000002AAA');
const contact = '003000000000001AAA';
const record = {
  Id: id,
  Subject: 'Renewal review',
  IsAllDayEvent: false,
  StartDateTime: '2026-03-04T15:00:00.000+0000',
  EndDateTime: '2026-03-04T16:00:00.000+0000',
};
const one = (row: object) => ({ totalSize: 1, done: true, records: [row] });
const none = { totalSize: 0, done: true, records: [] };
const select =
  'SELECT Id, Subject, StartDateTime, EndDateTime, IsAllDayEvent, Owner.Type, Who.Type, What.Type FROM Event';

describe('meetings', () => {
  it('reads one meeting from the events, with every row an event', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await meetings.get?.(callContext(http, cache), id, {});
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Id = '${id}'` });
    expect(got).toMatchObject({ ok: true, value: { startAt: '2026-03-04T15:00:00.000Z', attendees: [] } });
  });

  it('creates an event with its whole timing', async () => {
    const { http, sent } = fakeHttp([{ id }, one(record)]);
    const input = MeetingCreate.parse({
      subject: 'Renewal review',
      startAt: '2026-03-04T15:00:00Z',
      endAt: '2026-03-04T16:00:00Z',
      allDay: false,
      attendees: [],
      links: [{ objectType: 'contact', id: contact }],
    });
    const got = await meetings.create?.(callContext(http, cache), input);
    expect(sent[0]).toMatchObject({ method: 'POST', url: expect.stringMatching(/\/sobjects\/Event$/u) });
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: {
        Subject: 'Renewal review',
        IsAllDayEvent: false,
        StartDateTime: '2026-03-04T15:00:00.000Z',
        EndDateTime: '2026-03-04T16:00:00.000Z',
        WhoId: contact,
        WhatId: null,
      },
    });
    expect(got).toMatchObject({ ok: true, value: { id } });
  });

  it('lists the events from a moment on', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await meetings.list?.(callContext(http, cache), {
      modifiedSince: Instant.parse('2026-01-01T00:00:00.000Z'),
    });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE SystemModstamp >= 2026-01-01T00:00:00Z ORDER BY Id` });
    expect(got).toMatchObject({ ok: true, value: { items: [{ subject: 'Renewal review' }] } });
  });

  it('reads the meeting first when a change moves it, and keeps its length', async () => {
    const { http, sent } = fakeHttp([one(record), {}, one(record)]);
    const got = await meetings.update?.(callContext(http, cache), id, {
      changes: { startAt: Instant.parse('2026-03-05T09:00:00Z') },
      options: {},
    });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Id = '${id}'` });
    expect(sent[1]).toMatchObject({ method: 'PATCH' });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: {
        IsAllDayEvent: false,
        StartDateTime: '2026-03-05T09:00:00.000Z',
        EndDateTime: '2026-03-05T10:00:00.000Z',
      },
    });
    expect(got).toMatchObject({ ok: true });
  });

  it('changes a meeting without reading it first when the timing stays', async () => {
    const { http, sent } = fakeHttp([{}, one(record)]);
    await meetings.update?.(callContext(http, cache), id, { changes: { subject: 'Moved' }, options: {} });
    expect(sent[0]).toMatchObject({ method: 'PATCH' });
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { Subject: 'Moved' } });
  });

  it('gives back not found when the meeting to move is gone, and writes nothing', async () => {
    const { http, sent } = fakeHttp([none]);
    const got = await meetings.update?.(callContext(http, cache), id, { changes: { allDay: true }, options: {} });
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(1);
  });

  it('deletes an event', async () => {
    const { http, sent } = fakeHttp([{}]);
    expect(await meetings.delete?.(callContext(http, cache), id, {})).toEqual({ ok: true, value: undefined });
    expect(sent[0]).toMatchObject({ method: 'DELETE', url: expect.stringMatching(/\/sobjects\/Event\/00U/u) });
  });
});
