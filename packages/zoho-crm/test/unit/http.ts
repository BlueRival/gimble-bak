import {
  type AuthContext,
  type CallContext,
  type Classifier,
  Credentials,
  fail,
  type FieldCache,
  type HttpClient,
  type HttpRequest,
  type HttpResponse,
  type Outcome,
  parseJson,
  TenantSettings,
  TenantSummary,
} from '@gimble/server/connector';
import { fakeClock } from '@gimble/server/testkit';

/**
 * An HTTP client that answers each request with the next body in `bodies`, and keeps the requests. A null is an empty
 * answer with status 204. The classifier decides about each answer, as it does in core.
 */
export function fakeHttp(bodies: readonly (object | null)[]) {
  const sent: HttpRequest[] = [];
  const answer = (request: HttpRequest, classify: Classifier): Outcome<HttpResponse> => {
    sent.push(request);
    const body = bodies[sent.length - 1];
    const bodyText = body === null ? '' : JSON.stringify(body ?? {});
    const response = { status: body === null ? 204 : 200, headers: {}, bodyText };
    const meaning = classify(response);
    if (meaning.kind === 'ok') return { ok: true, value: response };
    if (meaning.kind === 'error') return { ok: false, error: meaning.error };
    return fail(meaning.reason, 'retry');
  };
  const http: HttpClient = {
    json: async (request, schema, classify) => {
      const got = answer(request, classify);
      if (!got.ok) return got;
      const parsed = parseJson(got.value.bodyText, schema);
      return parsed.ok
        ? { ok: true, value: { value: parsed.value, response: got.value } }
        : fail('response_invalid', 'bad');
    },
    text: async (request, classify) => answer(request, classify),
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
