import type { JsonValue } from '../connector.js';
import { z } from 'zod';

// The recording fetch of section 10 of the connector contract: what a live run sent and what came back.

/** One request and the response to it, in the parts a call fixture keeps. */
export interface Exchange {
  readonly request: {
    readonly method: string;
    /** Without the query. */
    readonly url: string;
    readonly query?: Readonly<Record<string, string>>;
    readonly body?: JsonValue;
  };
  readonly response: {
    readonly status: number;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: JsonValue;
  };
}

export interface RecordingFetch {
  /** Pass this to `connect` in place of the fetch it wraps. */
  readonly fetch: typeof globalThis.fetch;
  /** The exchanges since the last `take`, oldest first. Forgets them. */
  readonly take: () => readonly Exchange[];
}

/** A body as JSON when it parses as JSON, as text otherwise. */
function bodyOf(text: string): JsonValue {
  try {
    return z.json().parse(JSON.parse(text));
  } catch {
    return text;
  }
}

async function requestOf(request: Request): Promise<Exchange['request']> {
  const url = new URL(request.url);
  const query = Object.fromEntries(url.searchParams);
  const text = await request.text();
  return {
    method: request.method,
    url: `${url.origin}${url.pathname}`,
    ...(Object.keys(query).length > 0 && { query }),
    ...(text !== '' && { body: bodyOf(text) }),
  };
}

async function responseOf(response: Response): Promise<Exchange['response']> {
  const headers = Object.fromEntries([...response.headers].filter(([name]) => name !== 'set-cookie'));
  return { status: response.status, headers, body: bodyOf(await response.clone().text()) };
}

// The names OAuth gives them (RFC 6749). A sign-in or a refresh carries at least one.
const secretName = /\b(access_token|refresh_token|client_secret)\b/;

const carriesSecret = ({ request, response }: Exchange) =>
  secretName.test(JSON.stringify([request.query, request.body, response.body]));

/**
 * Wraps a fetch so that each request it sends and the response to it are kept until `take`. An exchange that signs in
 * or gets a new token is never kept.
 */
export function recordingFetch(fetch: typeof globalThis.fetch): RecordingFetch {
  let exchanges: Exchange[] = [];
  return {
    fetch: async (input, init) => {
      const request = await requestOf(new Request(input, init));
      const response = await fetch(input, init);
      const exchange = { request, response: await responseOf(response) };
      if (!carriesSecret(exchange)) exchanges.push(exchange);
      return response;
    },
    take: () => {
      const taken = exchanges;
      exchanges = [];
      return taken;
    },
  };
}
