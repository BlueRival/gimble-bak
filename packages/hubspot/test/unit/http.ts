import type { AuthContext, HttpClient, HttpRequest } from 'gimble/connector';
import { fakeClock } from '@gimble/testkit';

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
