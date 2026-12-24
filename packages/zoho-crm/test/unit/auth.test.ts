import { describe, expect, it } from 'vitest';
import { authFor } from '../../src/auth.js';
import { Options } from '../../src/options.js';
import { authContext, fakeHttp } from './http.js';

const token = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  api_domain: 'https://www.zohoapis.eu',
  token_type: 'Bearer',
  expires_in: 3600,
};
const org = { org: [{ id: '5725767000000020005', company_name: 'Example Co', type: 'production', iso_code: 'EUR' }] };
const callback = { code: 'code-1', location: 'eu', 'accounts-server': 'https://accounts.zoho.eu' };
const signedIn = {
  kind: 'oauth',
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  attributes: { apiDomain: 'https://www.zohoapis.eu', accountsServer: 'https://accounts.zoho.eu' },
} as const;

function auth(clientSecret: string | Record<string, string> = 'secret-1') {
  const made = authFor(Options.parse({ clientId: 'client-1', clientSecret }));
  if (!made.authorizationUrl || !made.exchange || !made.refresh || !made.revoke) throw new Error('oauth');
  return { url: made.authorizationUrl, exchange: made.exchange, refresh: made.refresh, revoke: made.revoke };
}
const exchange = (http: Parameters<typeof authContext>[0], callbackParams: Record<string, string>, secret?: object) =>
  auth(secret === undefined ? undefined : { ...secret }).exchange(authContext(http), {
    redirectUri: 'https://a.test/cb',
    callbackParams,
    attributes: {},
  });

describe('auth', () => {
  it('asks for offline access, so a refresh token comes back', () => {
    const url = new URL(auth().url({ redirectUri: 'https://a.test/cb', state: 's1', attributes: {} }));
    expect(url.origin + url.pathname).toBe('https://accounts.zoho.com/oauth/v2/auth');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('state')).toBe('s1');
    expect(url.searchParams.get('scope')).toContain('ZohoCRM.org.READ');
  });

  it('sends the code to the accounts server the redirect names, then reads the organization', async () => {
    const { http, sent } = fakeHttp([token, org]);
    const got = await exchange(http, callback);
    expect(sent[0]).toMatchObject({
      url: 'https://accounts.zoho.eu/oauth/v2/token',
      body: { kind: 'form', value: { grant_type: 'authorization_code', code: 'code-1', client_secret: 'secret-1' } },
    });
    expect(sent[1]).toMatchObject({
      url: 'https://www.zohoapis.eu/crm/v8/org',
      headers: { authorization: 'Zoho-oauthtoken access-1' },
    });
    expect(got).toMatchObject({
      ok: true,
      value: { credentials: signedIn, tenants: [{ tenantId: '5725767000000020005', name: 'Example Co' }] },
    });
  });

  it('sends nothing to an accounts server that is not one of the data centers', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await exchange(http, { ...callback, 'accounts-server': 'https://accounts.zoho.eu.evil.test' });
    expect(got.ok || got.error.code).toBe('response_invalid');
    expect(sent).toEqual([]);
  });

  it('refuses an API domain of another data center', async () => {
    const { http, sent } = fakeHttp([{ ...token, api_domain: 'https://www.zohoapis.in' }]);
    const got = await exchange(http, callback);
    expect(got.ok || got.error.code).toBe('response_invalid');
    expect(sent).toHaveLength(1);
  });

  it('uses the secret of the data center of the user', async () => {
    const { http, sent } = fakeHttp([token, org]);
    await exchange(http, callback, { us: 'secret-us', eu: 'secret-eu' });
    expect(sent[0]?.body).toMatchObject({ value: { client_secret: 'secret-eu' } });
  });

  it('says so when the options hold no secret for the data center of the user', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await exchange(http, callback, { us: 'secret-us' });
    expect(got.ok || got.error.code).toBe('rejected');
    expect(sent).toEqual([]);
  });

  it('refreshes at the same accounts server, and leaves it to core to keep the refresh token', async () => {
    const { access_token: _, refresh_token: __, ...rest } = token;
    const { http, sent } = fakeHttp([{ ...rest, access_token: 'access-2' }]);
    const got = await auth().refresh(authContext(http), signedIn);
    expect(sent[0]).toMatchObject({
      url: 'https://accounts.zoho.eu/oauth/v2/token',
      body: { value: { grant_type: 'refresh_token', refresh_token: 'refresh-1' } },
    });
    expect(got.ok && got.value).toEqual({
      kind: 'oauth',
      accessToken: 'access-2',
      accessTokenExpiresAt: '2026-01-01T01:00:00.000Z',
      attributes: signedIn.attributes,
    });
  });

  it('revokes the refresh token at the same accounts server', async () => {
    const { http, sent } = fakeHttp([{ status: 'success' }]);
    await auth().revoke(authContext(http), signedIn);
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: 'https://accounts.zoho.eu/oauth/v2/token/revoke',
      query: { token: 'refresh-1' },
    });
  });
});
