import { describe, expect, it } from 'vitest';
import { authFor } from '../../src/auth.js';
import { authContext, fakeHttp } from './http.js';

const client = { clientId: 'client-1', clientSecret: 'secret-1' };
const instanceUrl = 'https://example-co.my.salesforce.com';
const token = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  signature: 'signature-1',
  scope: 'refresh_token api',
  instance_url: instanceUrl,
  id: 'https://login.salesforce.com/id/00D000000000001AAA/005000000000001AAA',
  token_type: 'Bearer',
  issued_at: '1767225600000',
};
const accessOnly = { kind: 'oauth', accessToken: 'access-1', attributes: { instanceUrl } } as const;
const signedIn = { ...accessOnly, refreshToken: 'refresh-1' } as const;

function oauth(loginHost?: string) {
  const auth = authFor({ ...client, ...(loginHost === undefined ? {} : { loginHost }) });
  const { authorizationUrl, exchange, refresh, revoke } = auth;
  if (!authorizationUrl || !exchange || !refresh || !revoke) throw new Error('oauth');
  return { ...auth, authorizationUrl, exchange, refresh, revoke };
}

const callback = { redirectUri: 'https://a.test/cb', callbackParams: { code: 'code-1' }, attributes: {} };

describe('auth', () => {
  it('builds the sign-in address with the PKCE challenge and the scopes for the API and a refresh token', () => {
    const address = oauth().authorizationUrl({
      redirectUri: 'https://a.test/cb',
      state: 's1',
      pkceChallenge: 'challenge-1',
      attributes: {},
    });
    const url = new URL(address);
    expect(url.origin + url.pathname).toBe('https://login.salesforce.com/services/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'client-1',
      redirect_uri: 'https://a.test/cb',
      state: 's1',
      scope: 'api refresh_token',
      code_challenge: 'challenge-1',
      code_challenge_method: 'S256',
    });
  });

  it('signs in at the login host the options name', () => {
    const address = oauth('example-co.my.salesforce.com').authorizationUrl({
      redirectUri: 'https://a.test/cb',
      state: 's1',
      attributes: {},
    });
    const url = new URL(address);
    expect(url.origin + url.pathname).toBe('https://example-co.my.salesforce.com/services/oauth2/authorize');
    expect(url.searchParams.has('code_challenge')).toBe(false);
  });

  it('exchanges the code with the client and the PKCE verifier, and takes the org from the identity URL', async () => {
    const { http, sent } = fakeHttp([token]);
    const got = await oauth().exchange(authContext(http), { ...callback, pkceVerifier: 'verifier-1' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: 'https://login.salesforce.com/services/oauth2/token',
      auth: 'none',
      retrySafe: false,
      body: {
        kind: 'form',
        value: {
          grant_type: 'authorization_code',
          code: 'code-1',
          redirect_uri: 'https://a.test/cb',
          client_id: 'client-1',
          client_secret: 'secret-1',
          code_verifier: 'verifier-1',
        },
      },
    });
    expect(got).toEqual({
      ok: true,
      value: {
        credentials: { ...signedIn, scopes: ['refresh_token', 'api'] },
        tenants: [{ tenantId: '00D000000000001AAA', attributes: {} }],
      },
    });
  });

  it('keeps the instance URL without a trailing slash and sends no verifier when there is none', async () => {
    const { http, sent } = fakeHttp([{ ...token, instance_url: `${instanceUrl}/`, scope: undefined }]);
    const got = await oauth().exchange(authContext(http), callback);
    expect(sent[0]?.body).not.toHaveProperty('value.code_verifier');
    expect(got.ok && got.value.credentials).toEqual(signedIn);
  });

  it('refuses a token response whose identity URL names no org', async () => {
    const { http } = fakeHttp([{ ...token, id: 'https://login.salesforce.com/userinfo' }]);
    const got = await oauth().exchange(authContext(http), callback);
    expect(!got.ok && got.error.code).toBe('response_invalid');
  });

  it('refreshes with the refresh token and the client, and takes the instance URL of the answer', async () => {
    const moved = 'https://example-co2.my.salesforce.com';
    const { http, sent } = fakeHttp([
      { ...token, access_token: 'access-2', refresh_token: undefined, instance_url: moved },
    ]);
    const got = await oauth().refresh(authContext(http), signedIn);
    expect(sent[0]).toMatchObject({
      url: 'https://login.salesforce.com/services/oauth2/token',
      body: {
        kind: 'form',
        value: {
          grant_type: 'refresh_token',
          refresh_token: 'refresh-1',
          client_id: 'client-1',
          client_secret: 'secret-1',
        },
      },
    });
    expect(got).toEqual({
      ok: true,
      value: {
        kind: 'oauth',
        accessToken: 'access-2',
        scopes: ['refresh_token', 'api'],
        attributes: { instanceUrl: moved },
      },
    });
  });

  it('asks for a new sign-in when there is no refresh token', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await oauth().refresh(authContext(http), accessOnly);
    expect(!got.ok && got.error.code).toBe('auth_required');
    expect(sent).toEqual([]);
  });

  it('revokes the refresh token at the instance, which ends its access tokens too', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await oauth().revoke(authContext(http), signedIn);
    expect(got).toEqual({ ok: true, value: undefined });
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: `${instanceUrl}/services/oauth2/revoke`,
      auth: 'none',
      body: { kind: 'form', value: { token: 'refresh-1' } },
    });
  });

  it('revokes the access token when there is no refresh token', async () => {
    const { http, sent } = fakeHttp([]);
    await oauth().revoke(authContext(http), accessOnly);
    expect(sent[0]?.body).toEqual({ kind: 'form', value: { token: 'access-1' } });
  });

  it('puts the access token on a request as a bearer token', () => {
    expect(oauth().apply(signedIn)).toEqual({ headers: { authorization: 'Bearer access-1' } });
  });
});
