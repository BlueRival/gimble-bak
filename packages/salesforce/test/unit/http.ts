import {
  type AuthContext,
  type CallContext,
  Credentials,
  type FieldCache,
  type HttpClient,
  type HttpRequest,
  TenantSettings,
  TenantSummary,
} from '@gimble/server/connector';
import { fakeClock } from '@gimble/server/testkit';

/** An HTTP client that answers each request with the next body in `bodies`, and keeps the requests. */
export function fakeHttp(bodies: readonly object[]) {
  const sent: HttpRequest[] = [];
  const answer = (request: HttpRequest) => {
    sent.push(request);
    const body = bodies[sent.length - 1] ?? {};
    return { status: 200, headers: {}, bodyText: JSON.stringify(body) };
  };
  const http: HttpClient = {
    json: async (request, schema) => {
      const response = answer(request);
      const parsed = schema.safeParse(JSON.parse(response.bodyText));
      if (!parsed.success) return { ok: false, error: { code: 'response_invalid', message: 'bad', retryable: false } };
      return { ok: true, value: { value: parsed.data, response } };
    },
    text: async (request) => ({ ok: true, value: answer(request) }),
  };
  return { http, sent };
}

const ignore = () => undefined;
const logger = { debug: ignore, info: ignore, warn: ignore, error: ignore };

/** An auth context around `http`, with the clock at 2026-01-01T00:00:00Z. */
export function authContext(http: HttpClient): AuthContext {
  return { http, clock: fakeClock(), logger, signal: new AbortController().signal };
}

const noFields: FieldCache = {
  definitions: async () => ({ ok: true, value: [] }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};

/** The instance of the org the test credentials sign in to. */
export const instanceUrl = 'https://example-co.my.salesforce.com';

/** A call context around `http`, for one org signed in with OAuth, with `fields` as the field cache. */
export function callContext(http: HttpClient, fields: FieldCache = noFields): CallContext {
  return {
    ...authContext(http),
    tenant: TenantSummary.parse({ tenantId: '00D000000000001AAA', attributes: {} }),
    credentials: Credentials.parse({ kind: 'oauth', accessToken: 'access-1', attributes: { instanceUrl } }),
    fields,
  };
}
