import { describe, expect, it } from 'vitest';
import { changes } from '../../src/changes.js';
import { fail, type HttpClient } from '@gimble/server/connector';
import { callContext, fakeHttp } from './http.js';

const address = 'https://app.example.com/changes?watch=w-1';
const start = async (bodies: readonly object[], objectTypes: Parameters<typeof changes.start>[1]['objectTypes']) => {
  const { http, sent } = fakeHttp(bodies);
  return { sent, got: await changes.start(callContext(http), { address, secret: 's-1', objectTypes }) };
};
const made = (id: number) => ({ data: { id } });

/** Reads one webhook about activity 2, with these parts of it. */
function activity(action: string, data: object | null, previous: object | null) {
  const headers = { authorization: `Basic ${btoa('gimble:s-1')}` };
  const meta = { action, entity: 'activity', entity_id: '2', company_id: 7 };
  const body = JSON.stringify({ meta, data, previous });
  const read = changes.read({ method: 'POST', url: address, headers, body }, { now: 0, secret: 's-1' });
  return read.ok ? read.value.map(({ objectType, change }) => `${objectType} ${change}`) : read.error.code;
}

describe('changes', () => {
  it('makes one webhook for tasks, calls and meetings together, with the secret as the password', async () => {
    const { sent, got } = await start([made(4)], ['task', 'call', 'meeting']);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.pipedrive.com/api/v1/webhooks',
      retrySafe: false,
      body: {
        value: {
          subscription_url: address,
          event_action: '*',
          event_object: 'activity',
          version: '2.0',
          http_auth_user: 'gimble',
          http_auth_password: 's-1',
        },
      },
    });
    expect(got).toEqual({ ok: true, value: { attributes: { webhooks: '4' } } });
  });

  it('deletes the webhooks it made when a later one is refused', async () => {
    const { sent, got } = await start([made(4), {}], ['company', 'contact']);
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(sent.map(({ method, url }) => `${method} ${url.split('/').at(-1) ?? ''}`)).toEqual([
      'POST webhooks',
      'POST webhooks',
      'DELETE 4',
    ]);
  });

  it('tries to delete every webhook, and gives the failure of one that stays', async () => {
    const tried: string[] = [];
    const text: HttpClient['text'] = async ({ url }) => {
      tried.push(url.split('/').at(-1) ?? '');
      return url.endsWith('/1') ? fail('not_found', 'Gone.') : fail('unavailable', 'Down.');
    };
    const ctx = callContext({ ...fakeHttp([]).http, text });
    const stopped = await changes.stop(ctx, { attributes: { webhooks: '1,2,3' } });
    expect(stopped).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(tried).toEqual(['1', '2', '3']);
    expect(await changes.stop(ctx, { attributes: {} })).toEqual({ ok: true, value: undefined });
  });

  it('refuses a webhook without a user name and password', () => {
    const request = { method: 'POST', url: address, headers: {}, body: '{}' };
    expect(changes.read(request, { now: 0, secret: 's-1' })).toMatchObject({ error: { code: 'permission_denied' } });
  });

  it('reads the kind of an activity from its last state', () => {
    expect(activity('delete', null, { type: 'call' })).toEqual(['call deleted']);
    expect(activity('change', { type: 'lunch' }, { type: 'email' })).toEqual(['task updated']);
    expect(activity('change', { type: 'call' }, { subject: 'Hello' })).toEqual(['call updated']);
  });
});
