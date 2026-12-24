import type { ErrorCode } from '@gimble/server';
import { fail, type HttpClient } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { hubspot } from '../../src/index.js';
import { withLeadLinks } from '../../src/narrow.js';
import { callContext, fakeHttp } from './http.js';

const version = hubspot.configure({}).versions['2026-09'];
const features = version?.features ?? {};
const most = (got: Awaited<ReturnType<typeof withLeadLinks>>) =>
  got.ok
    ? [got.value.note, got.value.task, got.value.call, got.value.meeting].map((activity) => activity?.maxLinks?.lead)
    : got;
const refusing = (code: ErrorCode, retryable = false): HttpClient => {
  const refused = fail(code, 'No.', { retryable });
  return { json: async () => refused, text: async () => refused };
};

describe('withLeadLinks', () => {
  it('decides what each connection supports', () => {
    expect(version?.narrow).toBe(withLeadLinks);
  });

  it('leaves the features as they are when the connection can read leads, asking for one lead', async () => {
    const { http, sent } = fakeHttp([{ results: [] }]);
    expect(await withLeadLinks(callContext(http), features)).toEqual({ ok: true, value: features });
    expect(sent.map(({ method, url, query }) => [method, url, query])).toEqual([
      ['GET', 'https://api.hubapi.com/crm/objects/2026-09/leads', { limit: '1' }],
    ]);
  });

  it.each(['permission_denied', 'not_found', 'validation_failed', 'rejected'] as const)(
    'allows no lead links when the CRM answers a request for leads with %s, and changes nothing else',
    async (code) => {
      const got = await withLeadLinks(callContext(refusing(code)), features);
      expect(most(got)).toEqual([0, 0, 0, 0]);
      expect(got).toMatchObject({ ok: true, value: { lead: features.lead, email: features.email } });
    },
  );

  it.each(['auth_required', 'unavailable'] as const)('returns %s, which says nothing about leads', async (code) => {
    expect(await withLeadLinks(callContext(refusing(code)), features)).toMatchObject({ ok: false, error: { code } });
  });
});
