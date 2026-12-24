import { FieldDefinition, Instant, NoteCreate, RemoteId } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { notes } from '../../src/note.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'note',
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
  define('Title', 'text', { unifiedField: 'subject' }),
  define('ParentId', 'reference', { unifiedField: 'links' }),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'USD' }) }),
};
const id = RemoteId.parse('002000000000001AAA');
const account = '001000000000001AAA';
const record = { Id: id, Title: 'Call summary', ParentId: account, Parent: { Type: 'Account' } };
const one = (row: object) => ({ totalSize: 1, done: true, records: [row] });
const select = 'SELECT Id, Title, ParentId, Parent.Type FROM Note';

describe('notes', () => {
  it('reads one note with the kind of record it is on', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await notes.get?.(callContext(http, cache), id, {});
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Id = '${id}'` });
    expect(got).toMatchObject({ ok: true, value: { links: [{ objectType: 'company', id: account }] } });
  });

  it('creates a note on its one record', async () => {
    const { http, sent } = fakeHttp([{ id }, one(record)]);
    const input = NoteCreate.parse({ subject: 'Call summary', links: [{ objectType: 'company', id: account }] });
    const got = await notes.create?.(callContext(http, cache), input);
    expect(sent[0]).toMatchObject({ method: 'POST', url: expect.stringMatching(/\/sobjects\/Note$/u) });
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { Title: 'Call summary', ParentId: account } });
    expect(got).toMatchObject({ ok: true, value: { id } });
  });

  it('lists the notes from a moment on', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await notes.list?.(callContext(http, cache), {
      modifiedSince: Instant.parse('2026-01-01T00:00:00.000Z'),
    });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE SystemModstamp >= 2026-01-01T00:00:00Z ORDER BY Id` });
    expect(got).toMatchObject({ ok: true, value: { items: [{ subject: 'Call summary' }] } });
  });

  it('changes a note', async () => {
    const { http, sent } = fakeHttp([{}, one(record)]);
    await notes.update?.(callContext(http, cache), id, { changes: { subject: 'Renamed' }, options: {} });
    expect(sent[0]).toMatchObject({ method: 'PATCH' });
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { Title: 'Renamed' } });
  });

  it('deletes a note', async () => {
    const { http, sent } = fakeHttp([{}]);
    expect(await notes.delete?.(callContext(http, cache), id, {})).toEqual({ ok: true, value: undefined });
    expect(sent[0]).toMatchObject({ method: 'DELETE', url: expect.stringMatching(/\/sobjects\/Note\/002/u) });
  });
});
