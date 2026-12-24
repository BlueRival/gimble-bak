import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { changesFor } from '../../src/changes.js';

const secret = 'secret-1';
const { changes } = changesFor({ clientId: 'client-1', clientSecret: secret });
const sentAt = 1_767_225_600_000;
const minute = 60_000;

const url = 'https://app.example.com/crm';
const signed = { key: secret, address: url, later: 0, headers: {} };

/** Reads a body that was signed with `key` for `address`, `later` milliseconds after it was sent. */
function read(body: string, changed: Partial<typeof signed> = {}) {
  const { key, address, later, headers } = { ...signed, ...changed };
  const time = String(sentAt);
  const signature = createHmac('sha256', key).update(`POST${address}${body}${time}`).digest('base64');
  const own = { 'x-hubspot-signature-v3': signature, 'x-hubspot-request-timestamp': time, ...headers };
  const got = changes?.read({ method: 'POST', url, headers: own, body }, { now: sentAt + later });
  return got?.ok ? got.value : got?.error.code;
}
const event = (type: string, more: object = {}) =>
  JSON.stringify([{ subscriptionType: type, portalId: 33, objectId: 1, ...more }]);

describe('changes', () => {
  it('are absent without a client secret, which is their proof', () => {
    expect(changesFor({})).toEqual({});
  });

  it('refuses a request that is older than five minutes, has no valid time, or is for another address', () => {
    const body = event('contact.creation');
    expect(read(body, { later: 5 * minute })).toHaveLength(1);
    expect(read(body, { later: 5 * minute + 1 })).toBe('permission_denied');
    expect(read(body, { headers: { 'x-hubspot-request-timestamp': 'soon' } })).toBe('permission_denied');
    expect(read(body, { address: 'https://other.example.com/crm' })).toBe('permission_denied');
    expect(read(body, { key: 'guess' })).toBe('permission_denied');
  });

  it('gives an error for a signed body that is not a list of events', () => {
    expect(read('{"')).toBe('response_invalid');
    expect(read('{}')).toBe('response_invalid');
  });

  it('gives nothing for an event it does not know', () => {
    expect(read(event('conversation.newMessage'))).toEqual([]);
    expect(read(event('contact.toString'))).toEqual([]);
    expect(read(event('object.creation', { objectTypeId: '0-7' }))).toEqual([]);
    expect(read(event('company.merge'))).toEqual([]);
    expect(read(event('object.creation'))).toEqual([]);
    expect(read('[{"portalId":33,"objectId":1}]')).toEqual([]);
  });

  it('reads a merge without a new record as one into the primary record', () => {
    const merged = read(event('contact.merge', { primaryObjectId: 5, mergedObjectIds: [6] }));
    expect(merged).toEqual([
      { tenantId: '33', objectType: 'contact', id: '6', change: 'merged', mergedInto: '5' },
      { tenantId: '33', objectType: 'contact', id: '5', change: 'updated' },
    ]);
    const winner = { tenantId: '33', objectType: 'contact', id: '7', change: 'updated' };
    expect(read(event('contact.merge', { newObjectId: 7 }))).toEqual([winner]);
  });
});
