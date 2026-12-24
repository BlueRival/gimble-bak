import { describe, expect, it } from 'vitest';
import { changes } from '../../src/changes.js';
import { fail, type HttpClient } from '@gimble/server/connector';
import { callContext, fakeHttp } from './http.js';

const address = 'https://app.example.com/changes?watch=w-1';
const enabled = (...expiries: readonly string[]) => ({
  watch: [{ status: 'success', details: { events: expiries.map((channel_expiry) => ({ channel_expiry })) } }],
});
const start = async (answer: object) => {
  const { http, sent } = fakeHttp([answer]);
  const input = { address, secret: 's-1', objectTypes: ['company', 'meeting', 'user'] } as const;
  return { sent, got: await changes.start(callContext(http), input) };
};
const read = (event: object) => {
  const body = JSON.stringify({ token: 's-1', module: 'Leads', ids: ['1'], operation: 'insert', ...event });
  const got = changes.read({ method: 'POST', url: address, headers: {}, body }, { now: 0, secret: 's-1' });
  return got.ok ? got.value : got.error.code;
};

describe('changes', () => {
  it('opens one channel for every module, for just under the week that Zoho allows', async () => {
    const { sent } = await start(enabled('2026-01-07T23:55:00+00:00'));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: 'POST',
      retrySafe: false,
      body: {
        value: {
          watch: [
            {
              channel_id: expect.stringMatching(/^[1-9]\d{14}$/),
              events: ['users.all', 'Accounts.all', 'Events.all'],
              channel_expiry: '2026-01-07T23:55:00+00:00',
              token: 's-1',
              notify_url: address,
              notify_on_related_action: false,
            },
          ],
        },
      },
    });
  });

  it('ends when the first module does, or when it was asked to when Zoho does not say', async () => {
    const { got } = await start(enabled('2026-01-02T02:00:00+02:00', '2026-01-03T00:00:00Z'));
    expect(got).toMatchObject({ ok: true, value: { endsAt: '2026-01-02T00:00:00.000Z' } });
    expect((await start(enabled('soon'))).got).toMatchObject({
      ok: true,
      value: { endsAt: '2026-01-07T23:55:00.000Z' },
    });
  });

  it('fails when Zoho refuses the channel in an answer with status 200', async () => {
    const { got } = await start({ watch: [{ status: 'error', code: 'INVALID_DATA' }] });
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });

  it('closes the channel it opened, says when Zoho did not, and sends nothing without one', async () => {
    const { http, sent } = fakeHttp([{}]);
    expect((await changes.stop(callContext(http), { attributes: { channel: '12' } })).ok).toBe(true);
    expect(sent).toMatchObject([{ method: 'DELETE', query: { channel_ids: '12' } }]);
    const text: HttpClient['text'] = async () => fail('unavailable', 'Down.');
    const down = callContext({ ...http, text });
    expect(await changes.stop(down, { attributes: { channel: '12' } })).toMatchObject({
      error: { code: 'unavailable' },
    });
    expect((await changes.stop(down, { attributes: {} })).ok).toBe(true);
  });

  it('gives one change for each record, and an update for an operation it does not know', () => {
    expect(read({ ids: ['1', 2], operation: 'delete' })).toEqual([
      { objectType: 'lead', id: '1', change: 'deleted' },
      { objectType: 'lead', id: '2', change: 'deleted' },
    ]);
    expect(read({ operation: 'approve' })).toEqual([{ objectType: 'lead', id: '1', change: 'updated' }]);
    expect(read({ module: 'Quotes' })).toEqual([]);
  });

  it('refuses a notification without a token', () => {
    expect(read({ token: null })).toBe('permission_denied');
  });
});
