import {
  type AuthContext,
  type CallContext,
  Credentials,
  type FieldCache,
  type HttpClient,
  type HttpRequest,
  TenantSettings,
  TenantSummary,
} from '@gimble/core/connector';
import { fakeClock } from '@gimble/core/testkit';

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

/** A call context around `http`, for tenant 7 signed in at the EU data center, with `fields` as the field cache. */
export function callContext(http: HttpClient, fields: FieldCache = noFields): CallContext {
  return {
    ...authContext(http),
    tenant: TenantSummary.parse({ tenantId: '7', attributes: {} }),
    credentials: Credentials.parse({
      kind: 'oauth',
      accessToken: 'access-1',
      attributes: { apiDomain: 'https://www.zohoapis.eu', accountsServer: 'https://accounts.zoho.eu' },
    }),
    fields,
  };
}
