// The check of an API key, written from these sections of https://developers.freshworks.com/crm/api/:
// #authentication (Authorization: Token token=<key>)
// #admin_configuration (selector/owners; no address names the account, so its address is its id)
import { type ConnectorAuth, Credentials, type HttpRequest, SignedIn } from '@gimble/server/connector';
import { urlOf } from './api.js';
import { classify } from './classify.js';
import { Owners } from './vendor/config.js';

const apply: ConnectorAuth['apply'] = (credentials) => ({
  headers: { authorization: `Token token=${credentials.kind === 'api_key' ? credentials.apiKey : ''}` },
});

export const auth = {
  apply,
  verifyApiKey: async (ctx, { apiKey, attributes }) => {
    const credentials = Credentials.parse({ kind: 'api_key', apiKey, attributes });
    const request: HttpRequest = {
      method: 'GET',
      url: urlOf(credentials, 'selector/owners'),
      operation: 'setup.verify',
      retrySafe: true,
      auth: 'none',
      ...apply(credentials),
    };
    const got = await ctx.http.json(request, Owners, classify);
    if (!got.ok) return got;
    const tenant = { tenantId: attributes['bundleAlias'], attributes: {} };
    return { ok: true, value: SignedIn.parse({ credentials, tenants: [tenant] }) };
  },
} satisfies ConnectorAuth;
