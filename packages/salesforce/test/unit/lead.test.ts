import { FieldDefinition, RemoteId } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { leads } from '../../src/lead.js';
import { queueDefinition } from '../../src/map/lead.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'lead',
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
  define('LastName', 'text', { unifiedField: 'lastName' }),
  define('OwnerId', 'reference', { unifiedField: 'ownerId' }),
  queueDefinition('lead'),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};
const id = RemoteId.parse('00Q000000000001AAA');
const queue = '00G000000000001AAA';
const record = { Id: id, LastName: 'Example', OwnerId: queue, Owner: { Type: 'Queue' } };

describe('leads', () => {
  it('lists leads with the kind of each owner, and gives a queue owner as the queue field', async () => {
    const { http, sent } = fakeHttp([{ totalSize: 1, done: true, records: [record] }]);
    const got = await leads.list?.(callContext(http, cache), {});
    expect(sent[0]?.query).toEqual({ q: 'SELECT Id, LastName, OwnerId, Owner.Type FROM Lead ORDER BY Id' });
    expect(got).toMatchObject({ ok: true, value: { items: [{ customFields: { owner_queue: { value: queue } } }] } });
  });

  it('reads one lead with the kind of its owner', async () => {
    const { http, sent } = fakeHttp([{ totalSize: 1, done: true, records: [record] }]);
    const got = await leads.get?.(callContext(http, cache), id, {});
    expect(sent[0]?.query).toEqual({ q: `SELECT Id, LastName, OwnerId, Owner.Type FROM Lead WHERE Id = '${id}'` });
    expect(got).toMatchObject({ ok: true, value: { lastName: 'Example', converted: false } });
  });

  it('updates a lead with nothing to clear, and reads it back', async () => {
    const { http, sent } = fakeHttp([{}, { totalSize: 1, done: true, records: [record] }]);
    const got = await leads.update?.(callContext(http, cache), id, { changes: { lastName: 'Sample' }, options: {} });
    expect(sent[0]?.method).toBe('PATCH');
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { LastName: 'Sample' } });
    expect(got).toMatchObject({ ok: true });
  });
});
