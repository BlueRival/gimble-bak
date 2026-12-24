// Sign-in, token refresh and API token checks, written from:
// https://pipedrive.readme.io/docs/marketplace-oauth-authorization (authorize, code exchange, refresh, api_domain)
// https://pipedrive.readme.io/docs/core-api-concepts-authentication (the x-api-token header)
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users/me: company id and name)
// The docs name no revoke endpoint, so revoke is not declared.
import { Instant } from '@gimble/server';
import {
  type AuthContext,
  type ConnectorAuth,
  Credentials,
  fail,
  type HttpRequest,
  type Outcome,
  SignedIn,
} from '@gimble/server/connector';
import { AUTHORIZE_URL, TOKEN_URL, v1 } from './api.js';
import { classify } from './classify.js';
import type { Options } from './options.js';
import { Me, Token } from './vendor/auth.js';

type Client = Readonly<{ clientId: string; clientSecret: string }>;

/** How the credentials go on a request: an access token as a bearer token, an API token in its own header. */
export function apply(credentials: Credentials) {
  if (credentials.kind === 'oauth') return { headers: { authorization: `Bearer ${credentials.accessToken}` } };
  return { headers: { 'x-api-token': credentials.apiKey } };
}

/** Reads the company the credentials belong to: its id becomes the tenant id. */
async function company(ctx: AuthContext, credentials: Credentials): Promise<Outcome<SignedIn>> {
  const request: HttpRequest = {
    method: 'GET',
    url: v1(credentials, 'users/me'),
    operation: 'user.me',
    retrySafe: true,
    auth: 'none',
  };
  const got = await ctx.http.json({ ...request, ...apply(credentials) }, Me, classify);
  if (!got.ok) return got;
  const { company_id: id, company_name: name } = got.value.value.data;
  if (id === undefined) return fail('response_invalid', 'The CRM did not name the company of this sign-in.');
  const tenant = { tenantId: String(id), attributes: {}, ...(name ? { name } : {}) };
  return { ok: true, value: SignedIn.parse({ credentials, tenants: [tenant] }) };
}

function credentialsOf(ctx: AuthContext, token: Token): Credentials {
  const expiresAt = Instant.parse(new Date(ctx.clock.now() + token.expires_in * 1000).toISOString());
  const scopes = token.scope?.split(',').filter((scope) => scope !== '');
  return Credentials.parse({
    kind: 'oauth',
    accessToken: token.access_token,
    accessTokenExpiresAt: expiresAt,
    attributes: { apiDomain: token.api_domain.replace(/\/+$/, '') },
    ...(token.refresh_token === undefined ? {} : { refreshToken: token.refresh_token }),
    ...(scopes === undefined ? {} : { scopes }),
  });
}

function oauth({ clientId, clientSecret }: Client): Omit<ConnectorAuth, 'apply'> {
  const token = async (ctx: AuthContext, form: Readonly<Record<string, string>>) => {
    const request: HttpRequest = {
      method: 'POST',
      url: TOKEN_URL,
      operation: 'oauth.token',
      retrySafe: false,
      auth: { kind: 'basic', user: clientId, password: clientSecret },
      body: { kind: 'form', value: form },
    };
    const got = await ctx.http.json(request, Token, classify);
    return got.ok ? { ok: true as const, value: credentialsOf(ctx, got.value.value) } : got;
  };
  return {
    authorizationUrl: ({ redirectUri, state }) =>
      `${AUTHORIZE_URL}?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state }).toString()}`,
    exchange: async (ctx, { redirectUri, callbackParams }) => {
      const code = callbackParams['code'] ?? '';
      const got = await token(ctx, { grant_type: 'authorization_code', code, redirect_uri: redirectUri });
      return got.ok ? company(ctx, got.value) : got;
    },
    refresh: async (ctx, credentials) => {
      if (credentials.kind !== 'oauth' || credentials.refreshToken === undefined) {
        return fail('auth_required', 'These credentials cannot be refreshed. Sign in again.');
      }
      return token(ctx, { grant_type: 'refresh_token', refresh_token: credentials.refreshToken });
    },
  };
}

/** The auth functions for the options: OAuth when the app's client id is given, otherwise API tokens. */
export function authFor(options: Options): ConnectorAuth {
  const verifyApiKey: ConnectorAuth['verifyApiKey'] = (ctx, { apiKey }) =>
    company(ctx, Credentials.parse({ kind: 'api_key', apiKey, attributes: {} }));
  const { clientId, clientSecret } = options;
  if (clientId === undefined || clientSecret === undefined) return { apply, verifyApiKey };
  return { apply, verifyApiKey, ...oauth({ clientId, clientSecret }) };
}
