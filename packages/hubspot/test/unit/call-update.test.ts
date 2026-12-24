import { CallUpdate, RemoteId } from '@gimble/server';
import type { HttpClient } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { calls } from '../../src/call.js';
import { callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('48');
const none = { results: [] };
const links = [none, none, none, none];
const call = (properties: Record<string, string>) => ({
  id: '48',
  properties: { hs_timestamp: '2026-02-01T09:00:00.000Z', ...properties },
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});
const outbound = call({ hs_call_direction: 'OUTBOUND', hs_call_to_number: '+1 555 0100' });

const update = (http: HttpClient, changes: object, clear: readonly string[] = []) =>
  calls.update?.(callContext(http), id, { changes: CallUpdate.parse(changes), options: { clear } });

/** The properties of the one update that was sent. */
const written = (sent: ReturnType<typeof fakeHttp>['sent']) =>
  sent.filter(({ method }) => method === 'PATCH').map(({ body }) => body);
const properties = (value: object) => [{ kind: 'json', value: { properties: value } }];

describe('calls.update', () => {
  it('writes a phone alone as the number that the direction of the call says', async () => {
    const { http, sent } = fakeHttp([outbound, ...links, outbound, outbound, ...links]);
    expect(await update(http, { phone: '+1 555 0101' })).toMatchObject({ ok: true });
    expect(written(sent)).toEqual(properties({ hs_call_to_number: '+1 555 0101', hs_call_direction: 'OUTBOUND' }));
  });

  it('keeps the phone of the other party when only the direction changes', async () => {
    const { http, sent } = fakeHttp([outbound, ...links, outbound, outbound, ...links]);
    expect(await update(http, { direction: 'inbound' })).toMatchObject({ ok: true });
    expect(written(sent)).toEqual(properties({ hs_call_from_number: '+1 555 0100', hs_call_direction: 'INBOUND' }));
  });

  it('refuses a phone for a call without a direction, and writes nothing', async () => {
    const { http, sent } = fakeHttp([call({}), ...links]);
    const got = await update(http, { phone: '+1 555 0101' });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'phone' }] } });
    expect(written(sent)).toEqual([]);
  });

  it('writes nothing when the call cannot be read', async () => {
    const { http, sent } = fakeHttp([{ refused: true }]);
    expect(await update(http, { phone: '+1 555 0101' })).toMatchObject({ ok: false });
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['neither changes', { subject: 'A' }, []],
    ['both are given', { phone: '+1 555 0101', direction: 'inbound' }, []],
    ['the direction is emptied', { subject: 'A' }, ['direction']],
  ])('does not read the call first when %s', async (_, changes, clear) => {
    const { http, sent } = fakeHttp([outbound, outbound, ...links]);
    await update(http, changes, clear);
    expect(sent[0]?.method).toBe('PATCH');
  });
});
