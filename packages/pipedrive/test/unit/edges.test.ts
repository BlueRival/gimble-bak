import { RemoteId } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { authFor } from '../../src/auth.js';
import { classify } from '../../src/classify.js';
import { fields } from '../../src/fields.js';
import { pipedrive } from '../../src/index.js';
import { v1Instant } from '../../src/map/time.js';
import { setupFor } from '../../src/setup.js';
import { users } from '../../src/user.js';
import { authContext, callContext, fakeHttp } from './http.js';

const client = { clientId: 'client-1', clientSecret: 'secret-1' };
const input = { redirectUri: 'https://a.test/cb', callbackParams: { code: 'code-1' }, attributes: {} };
const bare = { access_token: 'a', expires_in: 60, api_domain: 'https://example-co.pipedrive.com/' };
const exchange = (bodies: readonly object[]) => {
  const { http } = fakeHttp(bodies);
  return authFor(client).exchange?.(authContext(http), input);
};
const code = (status: number, bodyText: string, headers: Record<string, string> = {}) => {
  const got = classify({ status, headers, bodyText });
  return got.kind === 'error' ? got.error.code : got.kind;
};

describe('sign-in edges', () => {
  it('refuses a sign-in whose current user names no company', async () => {
    const got = await exchange([bare, { success: true, data: { id: 1 } }]);
    expect(got?.ok === false && got.error.code).toBe('response_invalid');
  });

  it('keeps a token without refresh token or scopes, trims the host, and drops an empty company name', async () => {
    const got = await exchange([bare, { success: true, data: { company_id: 5, company_name: null } }]);
    expect(got?.ok && got.value.credentials).toEqual({
      kind: 'oauth',
      accessToken: 'a',
      accessTokenExpiresAt: '2026-01-01T00:01:00.000Z',
      attributes: { apiDomain: 'https://example-co.pipedrive.com' },
    });
    expect(got?.ok && got.value.tenants).toEqual([{ tenantId: '5', attributes: {} }]);
  });

  it('passes on a failed token request and a failed current-user read', async () => {
    const noToken = await exchange([{ error: 'invalid_grant' }]);
    const noUser = await exchange([bare, { success: false }]);
    expect([noToken?.ok, noUser?.ok]).toEqual([false, false]);
  });

  it('asks for the API token again when the value is absent', () => {
    const got = setupFor({}).plan({});
    expect(got.ok || got.error.code).toBe('validation_failed');
  });
});

describe('classify edges', () => {
  it('refuses redirects and reads unknown 4xx as rejected', () => {
    expect([code(302, ''), code(409, '{}'), code(422, 'not json')]).toEqual([
      'response_invalid',
      'rejected',
      'rejected',
    ]);
  });

  it('retries a 429 that carries no rate limit headers', () => {
    expect(code(429, '{}')).toBe('retry');
  });

  it('reports no quota when the headers are missing, and no limit when only the remaining count is sent', () => {
    expect(classify({ status: 200, headers: {}, bodyText: '{}' })).toEqual({ kind: 'ok' });
    const got = classify({ status: 200, headers: { 'x-ratelimit-remaining': '3' }, bodyText: '{}' });
    expect(got).toEqual({ kind: 'ok', quota: { rule: 'rate', remaining: 3 } });
  });

  it('keeps no diagnostic when the body names no error', () => {
    const got = classify({ status: 500, headers: {}, bodyText: '{}' });
    expect(got.kind === 'error' && got.diagnostic).toEqual({});
  });
});

describe('read edges', () => {
  it('passes on failed reads of users and settings', async () => {
    const { http } = fakeHttp([{}, {}, {}]);
    const listed = await users.list?.(callContext(http), {});
    const got = await users.get?.(callContext(http), RemoteId.parse('1'), {});
    const settings = await fields.settings(callContext(http));
    expect([listed?.ok, got?.ok, settings.ok]).toEqual([false, false, false]);
  });

  it('reads an empty user list and settings without currency or time zone', async () => {
    const { http } = fakeHttp([{ data: null }, { data: { default_currency: null } }]);
    const listed = await users.list?.(callContext(http), {});
    expect(listed?.ok && listed.value.items).toEqual([]);
    expect(await fields.settings(callContext(http))).toEqual({ ok: true, value: {} });
  });

  it('reads a v1 time that is not in the documented format as absent', () => {
    expect([v1Instant('2026-01-02T03:04:05Z'), v1Instant(null), v1Instant('2026-13-40 99:99:99')]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('configure', () => {
  it('throws a usage error that names the bad option', () => {
    expect(() => pipedrive.configure({ clientId: 'c' })).toThrow(/clientSecret/);
    expect(() => pipedrive.configure({ scopes: [] })).toThrow(/options/);
  });

  it('uses the version the options name', () => {
    expect(pipedrive.configure({ defaultVersion: 'v2' }).defaultVersion).toBe('v2');
  });
});
