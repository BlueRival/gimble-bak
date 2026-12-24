// Sign-in, token refresh and revoke, written from:
// https://login.salesforce.com/.well-known/openid-configuration (endpoints, S256, client_secret_post)
// https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-web-server-flow.md (the code exchange)
// https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-refresh-token-flow.md (refresh; the access
// token lives as long as the app's session timeout, so the answer carries no expiry)
// https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-revoking-tokens.md (revoke: token=, at My
// Domain; revoking a refresh token also ends its access tokens)
// https://developer.salesforce.com/docs/atlas.en-us.chatterapi.meta/chatterapi/quickstart_connecting.htm (the token
// answer, and the identity URL that names the org)
// https://developer.salesforce.com/docs/atlas.en-us.mobile_sdk.meta/mobile_sdk/oauth_scope_parameter_values.htm
// (a refresh token comes only with the refresh_token scope)
import {
  type AuthContext,
  type ConnectorAuth,
  Credentials,
  fail,
  type HttpRequest,
  type Outcome,
  SignedIn,
} from '@gimble/server/connector';
import { authorizeUrl, LOGIN_HOST, revokeUrl, tokenUrl } from './api.js';
import { classify } from './classify.js';
import type { Options } from './options.js';
import { Token } from './vendor/auth.js';

/** The scopes asked for: the REST API, and a refresh token, which `api` alone does not give. */
const scopes = 'api refresh_token';

/** The org id in an identity URL: https://login.salesforce.com/id/<org id>/<user id>. */
const orgInId = /\/id\/([A-Za-z0-9]{15,18})\/[A-Za-z0-9]{15,18}\/?$/;

/** How the credentials go on a request: the access token as a bearer token. */
export function apply(credentials: Credentials) {
  const token = credentials.kind === 'oauth' ? credentials.accessToken : credentials.apiKey;
  return { headers: { authorization: `Bearer ${token}` } };
}

function credentialsOf(token: Token): Credentials {
  const granted = token.scope?.split(' ').filter((scope) => scope !== '');
  return Credentials.parse({
    kind: 'oauth',
    accessToken: token.access_token,
    attributes: { instanceUrl: token.instance_url.replace(/\/+$/, '') },
    ...(token.refresh_token === undefined ? {} : { refreshToken: token.refresh_token }),
    ...(granted === undefined ? {} : { scopes: granted }),
  });
}

/** The credentials and the one org they reach, whose id comes from the identity URL. */
function signedIn(token: Token): Outcome<SignedIn> {
  const org = orgInId.exec(new URL(token.id).pathname)?.[1];
  if (org === undefined) return fail('response_invalid', 'The CRM did not name the org of this sign-in.');
  return {
    ok: true,
    value: SignedIn.parse({ credentials: credentialsOf(token), tenants: [{ tenantId: org, attributes: {} }] }),
  };
}

function post(url: string, operation: string, form: Readonly<Record<string, string>>): HttpRequest {
  return { method: 'POST', url, operation, retrySafe: false, auth: 'none', body: { kind: 'form', value: form } };
}

async function revoke(ctx: AuthContext, credentials: Credentials): Promise<Outcome<void>> {
  const token =
    credentials.kind === 'oauth' ? (credentials.refreshToken ?? credentials.accessToken) : credentials.apiKey;
  const got = await ctx.http.text(post(revokeUrl(credentials), 'oauth.revoke', { token }), classify);
  return got.ok ? { ok: true, value: undefined } : got;
}

/** The auth functions: OAuth with PKCE at the login host of the options. */
export function authFor({ clientId, clientSecret, loginHost = LOGIN_HOST }: Options): ConnectorAuth {
  const client = { client_id: clientId, client_secret: clientSecret };
  const token = async (ctx: AuthContext, form: Readonly<Record<string, string>>) => {
    const got = await ctx.http.json(post(tokenUrl(loginHost), 'oauth.token', { ...form, ...client }), Token, classify);
    return got.ok ? { ok: true as const, value: got.value.value } : got;
  };
  return {
    apply,
    revoke,
    authorizationUrl: ({ redirectUri, state, pkceChallenge }) => {
      const pkce = pkceChallenge === undefined ? {} : { code_challenge: pkceChallenge, code_challenge_method: 'S256' };
      const query = { response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state, scope: scopes };
      return `${authorizeUrl(loginHost)}?${new URLSearchParams({ ...query, ...pkce }).toString()}`;
    },
    exchange: async (ctx, { redirectUri, callbackParams, pkceVerifier }) => {
      const code = callbackParams['code'] ?? '';
      const verifier = pkceVerifier === undefined ? {} : { code_verifier: pkceVerifier };
      const got = await token(ctx, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, ...verifier });
      return got.ok ? signedIn(got.value) : got;
    },
    refresh: async (ctx, credentials) => {
      if (credentials.kind !== 'oauth' || credentials.refreshToken === undefined) {
        return fail('auth_required', 'These credentials cannot be refreshed. Sign in again.');
      }
      const got = await token(ctx, { grant_type: 'refresh_token', refresh_token: credentials.refreshToken });
      return got.ok ? { ok: true, value: credentialsOf(got.value) } : got;
    },
  };
}
