// Sign-in and token refresh, written from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (authorize, token, refresh, PKCE)
// https://learn.microsoft.com/en-us/power-apps/developer/data-platform/authenticate-oauth (the user_impersonation scope
// of an environment)
// https://learn.microsoft.com/en-us/power-apps/developer/data-platform/webapi/reference/whoami (the organization id)
// There is no endpoint that revokes a refresh token.
import {
  type AuthContext,
  type ConnectorAuth,
  Credentials,
  fail,
  type HttpRequest,
  type Outcome,
  SignedIn,
} from '@gimble/server/connector';
import { authorizeUrl, environmentOf, rest, tokenUrl, versionHeaders } from './api.js';
import { classify, classifyToken } from './classify.js';
import type { Options } from './options.js';
import { Token, WhoAmI } from './vendor/auth.js';

/** The scopes to ask for: the environment as the user, and a refresh token. */
const scopesOf = (environmentUrl: string) => `${environmentUrl}/user_impersonation offline_access openid`;

/** How the credentials go on a request. */
export function apply(credentials: Credentials) {
  const token = credentials.kind === 'oauth' ? credentials.accessToken : credentials.apiKey;
  return { headers: { ...versionHeaders, authorization: `Bearer ${token}` } };
}

function credentialsOf(ctx: AuthContext, token: Token, environmentUrl: string): Credentials {
  return Credentials.parse({
    kind: 'oauth',
    accessToken: token.access_token,
    accessTokenExpiresAt: new Date(ctx.clock.now() + token.expires_in * 1000).toISOString(),
    attributes: { environmentUrl },
    ...(token.refresh_token === undefined ? {} : { refreshToken: token.refresh_token }),
    ...(token.scope === undefined ? {} : { scopes: token.scope.split(' ').filter((scope) => scope !== '') }),
  });
}

/** Reads which organization the credentials reach. */
async function organization(ctx: AuthContext, credentials: Credentials): Promise<Outcome<SignedIn>> {
  const request: HttpRequest = {
    method: 'GET',
    url: rest(credentials, 'WhoAmI'),
    operation: 'who_am_i',
    retrySafe: true,
    auth: 'none',
  };
  const got = await ctx.http.json({ ...request, ...apply(credentials) }, WhoAmI, classify);
  if (!got.ok) return got;
  const tenants = [{ tenantId: got.value.value.OrganizationId.toLowerCase(), attributes: {} }];
  return { ok: true, value: SignedIn.parse({ credentials, tenants }) };
}

type Form = Readonly<Record<string, string>>;

/** Asks the token address for a token of an environment. */
function tokenFrom({ clientId, clientSecret }: Options) {
  return async (ctx: AuthContext, address: string | undefined, form: Form): Promise<Outcome<Credentials>> => {
    const environmentUrl = environmentOf(address ?? '');
    if (environmentUrl === undefined) return fail('auth_required', 'The sign-in names no environment. Sign in again.');
    const client = { client_id: clientId, client_secret: clientSecret, scope: scopesOf(environmentUrl) };
    const request: HttpRequest = {
      method: 'POST',
      url: tokenUrl,
      operation: 'oauth.token',
      retrySafe: false,
      auth: 'none',
      body: { kind: 'form', value: { ...form, ...client } },
    };
    const got = await ctx.http.json(request, Token, classifyToken);
    return got.ok ? { ok: true, value: credentialsOf(ctx, got.value.value, environmentUrl) } : got;
  };
}

/** The auth functions: OAuth with PKCE, for the environment that setup asked for. */
export function authFor(options: Options): ConnectorAuth {
  const token = tokenFrom(options);
  return {
    apply,
    authorizationUrl: ({ redirectUri, state, pkceChallenge, attributes }) => {
      const pkce = pkceChallenge === undefined ? {} : { code_challenge: pkceChallenge, code_challenge_method: 'S256' };
      const scope = scopesOf(attributes['environmentUrl'] ?? '');
      const query = { response_type: 'code', client_id: options.clientId, redirect_uri: redirectUri, state, scope };
      return `${authorizeUrl}?${new URLSearchParams({ ...query, ...pkce }).toString()}`;
    },
    exchange: async (ctx, { redirectUri, callbackParams, pkceVerifier, attributes }) => {
      const verifier = pkceVerifier === undefined ? {} : { code_verifier: pkceVerifier };
      const code = callbackParams['code'] ?? '';
      const form = { grant_type: 'authorization_code', code, redirect_uri: redirectUri, ...verifier };
      const got = await token(ctx, attributes['environmentUrl'], form);
      return got.ok ? organization(ctx, got.value) : got;
    },
    refresh: async (ctx, credentials) => {
      if (credentials.kind !== 'oauth' || credentials.refreshToken === undefined) {
        return fail('auth_required', 'These credentials cannot be refreshed. Sign in again.');
      }
      const form = { grant_type: 'refresh_token', refresh_token: credentials.refreshToken };
      return token(ctx, credentials.attributes['environmentUrl'], form);
    },
  };
}
