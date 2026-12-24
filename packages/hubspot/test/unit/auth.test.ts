import { describe, expect, it } from 'vitest';
import { authFor } from '../../src/auth.js';
import { setupFor } from '../../src/setup.js';
import { authContext, fakeHttp } from './http.js';

const client = { clientId: 'client-1', clientSecret: 'secret-1' };
const token = {
  token_type: 'bearer',
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_in: 1800,
  hub_id: 7,
};
const account = { portalId: 7, portalName: 'Example Ltd', companyCurrency: 'USD', timeZone: 'UTC' };

function oauth() {
  const auth = authFor(client);
  if (auth.exchange === undefined || auth.refresh === undefined || auth.revoke === undefined) throw new Error('oauth');
  return { ...auth, exchange: auth.exchange, refresh: auth.refresh, revoke: auth.revoke };
}

describe('auth', () => {
  it('builds the sign-in address with the default scopes', () => {
    const url = new URL(
      oauth().authorizationUrl?.({ redirectUri: 'https://a.test/cb', state: 's1', attributes: {} }) ?? '',
    );
    expect(url.origin + url.pathname).toBe('https://app.hubspot.com/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-1',
      redirect_uri: 'https://a.test/cb',
      scope: 'oauth crm.objects.companies.read crm.objects.companies.write crm.objects.owners.read sales-email-read',
      state: 's1',
    });
  });

  it('exchanges the code, then reads the account for the tenant', async () => {
    const { http, sent } = fakeHttp([token, account]);
    const input = { redirectUri: 'https://a.test/cb', callbackParams: { code: 'code-1' }, attributes: {} };
    const got = await oauth().exchange(authContext(http), input);
    expect(sent[0]?.body).toEqual({
      kind: 'form',
      value: {
        grant_type: 'authorization_code',
        code: 'code-1',
        redirect_uri: 'https://a.test/cb',
        client_id: 'client-1',
        client_secret: 'secret-1',
      },
    });
    expect(sent[1]?.headers).toEqual({ authorization: 'Bearer access-1' });
    expect(got).toEqual({
      ok: true,
      value: {
        credentials: {
          kind: 'oauth',
          accessToken: 'access-1',
          accessTokenExpiresAt: '2026-01-01T00:30:00.000Z',
          refreshToken: 'refresh-1',
          attributes: {},
        },
        tenants: [{ tenantId: '7', name: 'Example Ltd', attributes: {} }],
      },
    });
  });

  it('keeps the old refresh token when a refresh names no new one', async () => {
    const { http, sent } = fakeHttp([{ access_token: 'access-2', expires_in: 1800 }]);
    const old = { kind: 'oauth', accessToken: 'access-1', refreshToken: 'refresh-1', attributes: {} } as const;
    const got = await oauth().refresh(authContext(http), old);
    expect(sent[0]?.body).toMatchObject({ value: { grant_type: 'refresh_token', refresh_token: 'refresh-1' } });
    expect(got.ok && got.value).toEqual({
      kind: 'oauth',
      accessToken: 'access-2',
      accessTokenExpiresAt: '2026-01-01T00:30:00.000Z',
      attributes: {},
    });
  });

  it('asks for a new sign-in when there is no refresh token', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await oauth().refresh(authContext(http), { kind: 'oauth', accessToken: 'a', attributes: {} });
    expect(got.ok ? undefined : got.error.code).toBe('auth_required');
    expect(sent).toEqual([]);
  });

  it('revokes the refresh token', async () => {
    const { http, sent } = fakeHttp([{}]);
    const creds = { kind: 'oauth', accessToken: 'a', refreshToken: 'refresh-1', attributes: {} } as const;
    expect(await oauth().revoke(authContext(http), creds)).toEqual({ ok: true, value: undefined });
    expect(sent[0]?.url).toBe('https://api.hubapi.com/oauth/2026-09/token/revoke');
    expect(sent[0]?.body).toMatchObject({ value: { token: 'refresh-1', token_type_hint: 'refresh_token' } });
  });

  it('cannot revoke a private app token', async () => {
    const got = await oauth().revoke(authContext(fakeHttp([]).http), { kind: 'api_key', apiKey: 'k', attributes: {} });
    expect(got.ok ? undefined : got.error.code).toBe('unsupported');
  });

  it('checks a private app token by reading the account', async () => {
    const { http, sent } = fakeHttp([{ portalId: 9 }]);
    const got = await authFor({}).verifyApiKey?.(authContext(http), { apiKey: 'pat-1', attributes: {} });
    expect(sent[0]?.headers).toEqual({ authorization: 'Bearer pat-1' });
    expect(got).toEqual({
      ok: true,
      value: {
        credentials: { kind: 'api_key', apiKey: 'pat-1', attributes: {} },
        tenants: [{ tenantId: '9', attributes: {} }],
      },
    });
  });

  it('offers no OAuth without the client id', () => {
    expect(Object.keys(authFor({})).sort()).toEqual(['apply', 'verifyApiKey']);
  });
});

describe('setup', () => {
  it('asks nothing for OAuth', () => {
    const setup = setupFor(client);
    expect(setup.inputs()).toEqual([]);
    expect(setup.plan({})).toEqual({ ok: true, value: { kind: 'authorization_code', attributes: {} } });
  });

  it('asks for a service key or a private app token without the client id', () => {
    const setup = setupFor({});
    expect(setup.inputs().map(({ key }) => key)).toEqual(['accessToken']);
    expect(setup.plan({ accessToken: ' pat-1 ' })).toEqual({
      ok: true,
      value: { kind: 'api_key', apiKey: 'pat-1', attributes: {} },
    });
    const missing = setup.plan({ accessToken: '  ' });
    expect(missing.ok ? undefined : missing.error.issues).toEqual([
      { path: 'accessToken', message: 'Enter the access token.' },
    ]);
  });
});
