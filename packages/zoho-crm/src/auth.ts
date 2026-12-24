// Sign-in, token refresh and revoke, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/auth-request.html (authorize; accounts-server in the redirect)
// https://www.zoho.com/crm/developer/docs/api/v8/access-refresh.html (the code exchange, api_domain)
// https://www.zoho.com/crm/developer/docs/api/v8/refresh.html
// https://www.zoho.com/crm/developer/docs/api/v8/revoke-tokens.html (POST with ?token=)
// https://www.zoho.com/crm/developer/docs/api/v8/scopes.html
import { Instant } from '@gimble/core';
import {
  type AuthContext,
  type ConnectorAuth,
  Credentials,
  fail,
  type HttpRequest,
  type Outcome,
  SignedIn,
} from '@gimble/core/connector';
import { apiHosts, authorizeUrl, type DataCenter, dataCenters, rest, revokeUrl, tokenUrl } from './api.js';
import { classify, classifyToken } from './classify.js';
import type { Options } from './options.js';
import { Organizations, Token } from './vendor/auth.js';

const scopes = [
  'ZohoCRM.modules.ALL',
  'ZohoCRM.users.READ',
  'ZohoCRM.org.READ',
  'ZohoCRM.settings.ALL',
  'ZohoCRM.coql.READ',
  'ZohoSearch.securesearch.READ',
].join(',');

const centers = Object.entries(dataCenters).map(([name, center]) => ({ name, center }));

/** The data center with this accounts server, or nothing when it is not one of Zoho's. */
const centerAt = (accountsServer: string | undefined) =>
  centers.find(({ center }) => `https://${center.accounts}` === accountsServer?.replace(/\/+$/, ''));

const elsewhere = () => fail('response_invalid', 'The CRM named a server that is not one of its data centers.');

/** How the credentials go on a request: the access token, under the name Zoho gives it. */
export function apply(credentials: Credentials) {
  const token = credentials.kind === 'oauth' ? credentials.accessToken : credentials.apiKey;
  return { headers: { authorization: `Zoho-oauthtoken ${token}` } };
}

/** The credentials of a token answer. Its API domain must belong to the data center that gave the token. */
function credentialsOf(ctx: AuthContext, token: Token, center: DataCenter): Outcome<Credentials> {
  const { protocol, host } = new URL(token.api_domain);
  if (!apiHosts(center).includes(host)) return elsewhere();
  const expiresAt = Instant.parse(new Date(ctx.clock.now() + token.expires_in * 1000).toISOString());
  const value = Credentials.parse({
    kind: 'oauth',
    accessToken: token.access_token,
    accessTokenExpiresAt: expiresAt,
    attributes: { apiDomain: `${protocol}//${host}`, accountsServer: `https://${center.accounts}` },
    ...(token.refresh_token === undefined ? {} : { refreshToken: token.refresh_token }),
  });
  return { ok: true, value };
}

/** Reads the organization the credentials belong to. */
async function organization(ctx: AuthContext, credentials: Credentials): Promise<Outcome<SignedIn>> {
  const request: HttpRequest = {
    method: 'GET',
    url: rest(credentials, 'org'),
    operation: 'org.get',
    retrySafe: true,
    auth: 'none',
  };
  const got = await ctx.http.json({ ...request, ...apply(credentials) }, Organizations, classify);
  if (!got.ok) return got;
  const [{ id, company_name: name }] = got.value.value.org;
  const tenant = { tenantId: id, attributes: {}, ...(name ? { name } : {}) };
  return { ok: true, value: SignedIn.parse({ credentials, tenants: [tenant] }) };
}

const post = (url: string, operation: string): HttpRequest => ({
  method: 'POST',
  url,
  operation,
  retrySafe: false,
  auth: 'none',
});

async function revoke(ctx: AuthContext, credentials: Credentials): Promise<Outcome<void>> {
  const found = centerAt(credentials.attributes['accountsServer']);
  if (found === undefined) return elsewhere();
  if (credentials.kind !== 'oauth' || credentials.refreshToken === undefined) return { ok: true, value: undefined };
  const request = { ...post(revokeUrl(found.center), 'oauth.revoke'), query: { token: credentials.refreshToken } };
  const got = await ctx.http.text(request, classifyToken);
  return got.ok ? { ok: true, value: undefined } : got;
}

type TokenForm = Readonly<Record<string, string>>;

/** Asks an accounts server for a token, with the client's secret for its data center. */
function tokenFrom({ clientId, clientSecret }: Options) {
  const secretAt = (name: string) =>
    typeof clientSecret === 'string'
      ? clientSecret
      : Object.entries(clientSecret).find(([center]) => center === name)?.[1];
  return async (ctx: AuthContext, server: string | undefined, form: TokenForm): Promise<Outcome<Credentials>> => {
    const found = centerAt(server);
    if (found === undefined) return elsewhere();
    const secret = secretAt(found.name);
    if (secret === undefined) {
      const failure = fail('rejected', 'This application is not set up for the region of this CRM account.');
      return { ...failure, diagnostic: { message: `The options have no client secret for ${found.name}.` } };
    }
    const value = { ...form, client_id: clientId, client_secret: secret };
    const request = { ...post(tokenUrl(found.center), 'oauth.token'), body: { kind: 'form', value } } as const;
    const got = await ctx.http.json(request, Token, classifyToken);
    return got.ok ? credentialsOf(ctx, got.value.value, found.center) : got;
  };
}

/** The auth functions for the options. */
export function authFor(options: Options): ConnectorAuth {
  const token = tokenFrom(options);
  return {
    apply,
    revoke,
    authorizationUrl: ({ redirectUri, state }) => {
      const query = { client_id: options.clientId, redirect_uri: redirectUri, state, scope: scopes };
      const asked = new URLSearchParams({ ...query, response_type: 'code', access_type: 'offline' });
      return `${authorizeUrl(dataCenters[options.dataCenter])}?${asked.toString()}`;
    },
    exchange: async (ctx, { redirectUri, callbackParams }) => {
      const form = { grant_type: 'authorization_code', code: callbackParams['code'] ?? '', redirect_uri: redirectUri };
      const got = await token(ctx, callbackParams['accounts-server'], form);
      return got.ok ? organization(ctx, got.value) : got;
    },
    refresh: async (ctx, credentials) => {
      if (credentials.kind !== 'oauth' || credentials.refreshToken === undefined) {
        return fail('auth_required', 'These credentials cannot be refreshed. Sign in again.');
      }
      const form = { grant_type: 'refresh_token', refresh_token: credentials.refreshToken };
      return token(ctx, credentials.attributes['accountsServer'], form);
    },
  };
}
