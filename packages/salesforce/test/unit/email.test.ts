import { FieldDefinition, Instant, LoggedEmailCreate, LoggedEmailUpdate, RemoteId } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { emails } from '../../src/email.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'email',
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
  define('CreatedDate', 'datetime', { unifiedField: 'createdAt', readOnly: true }),
  define('RelatedToId', 'reference', { unifiedField: 'links' }),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'USD' }) }),
};
const id = RemoteId.parse('02s000000000001AAA');
const account = '001000000000001AAA';
const record = {
  Id: id,
  Subject: 'Your quote',
  CreatedDate: '2026-01-02T03:04:05.000+0000',
  RelatedToId: account,
  RelatedTo: { Type: 'Account' },
};
const one = (row: object) => ({ totalSize: 1, done: true, records: [row] });
const select = 'SELECT Id, Subject, CreatedDate, RelatedToId, RelatedTo.Type FROM EmailMessage';

describe('emails', () => {
  it('reads one email that is not a draft, with the kind of record it is about', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await emails.get?.(callContext(http, cache), id, {});
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Id = '${id}' AND Status != '5'` });
    expect(got).toMatchObject({ ok: true, value: { links: [{ objectType: 'company', id: account }] } });
  });

  it('logs a new email as sent, about its one record', async () => {
    const { http, sent } = fakeHttp([{ id }, one(record)]);
    const input = LoggedEmailCreate.parse({
      subject: 'Your quote',
      at: '2026-01-02T03:00:00.000Z',
      to: [],
      cc: [],
      links: [{ objectType: 'company', id: account }],
    });
    const got = await emails.create?.(callContext(http, cache), input);
    expect(sent[0]).toMatchObject({ method: 'POST', url: expect.stringMatching(/\/sobjects\/EmailMessage$/u) });
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: { Subject: 'Your quote', MessageDate: '2026-01-02T03:00:00.000Z', RelatedToId: account, Status: '3' },
    });
    expect(got).toMatchObject({ ok: true, value: { id } });
  });

  it('lists the emails that are not drafts from a moment on', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await emails.list?.(callContext(http, cache), {
      modifiedSince: Instant.parse('2026-01-01T00:00:00.000Z'),
    });
    expect(sent[0]?.query).toEqual({
      q: `${select} WHERE Status != '5' AND SystemModstamp >= 2026-01-01T00:00:00Z ORDER BY Id`,
    });
    expect(got).toMatchObject({ ok: true, value: { items: [{ subject: 'Your quote' }] } });
  });

  it('updates only the custom fields of a sent email, and leaves its status as it is', async () => {
    const custom = define('Visible__c', 'text', { custom: true });
    const withCustom: FieldCache = {
      ...cache,
      definitions: async () => ({ ok: true, value: [...definitions, custom] }),
    };
    const { http, sent } = fakeHttp([one({ Id: id }), {}, one({ ...record, Visible__c: 'yes' })]);
    const got = await emails.update?.(callContext(http, withCustom), id, {
      changes: LoggedEmailUpdate.parse({ customFields: { Visible__c: { type: 'text', value: 'yes' } } }),
      options: {},
    });
    expect(sent[0]?.query).toEqual({ q: `SELECT Id FROM EmailMessage WHERE Id = '${id}' AND Status != '5'` });
    expect(sent[1]).toMatchObject({ method: 'PATCH', url: expect.stringMatching(/\/sobjects\/EmailMessage\/02s/u) });
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { Visible__c: 'yes' } });
    expect(got).toMatchObject({
      ok: true,
      value: { id, customFields: { Visible__c: { type: 'text', value: 'yes' } } },
    });
  });

  it('does not update a draft', async () => {
    const { http, sent } = fakeHttp([{ totalSize: 0, done: true, records: [] }]);
    const got = await emails.update?.(callContext(http, cache), id, { changes: {}, options: {} });
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(1);
  });

  it('deletes an email that is not a draft', async () => {
    const { http, sent } = fakeHttp([one({ Id: id }), {}]);
    expect(await emails.delete?.(callContext(http, cache), id, {})).toEqual({ ok: true, value: undefined });
    expect(sent[0]?.query).toEqual({ q: `SELECT Id FROM EmailMessage WHERE Id = '${id}' AND Status != '5'` });
    expect(sent[1]).toMatchObject({ method: 'DELETE', url: expect.stringMatching(/\/sobjects\/EmailMessage\/02s/u) });
  });

  it('does not delete a draft', async () => {
    const { http, sent } = fakeHttp([{ totalSize: 0, done: true, records: [] }]);
    expect(await emails.delete?.(callContext(http, cache), id, {})).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(sent).toHaveLength(1);
  });
});
