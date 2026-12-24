import type { FixtureResponse } from './fixtures.js';
import { mockFetch, type Sent } from './mock-fetch.js';

/** The request header that names the fixture file that answers the request. */
export const fixtureHeader = 'x-gimble-testkit-fixture';

/** Gives the response to a request. */
export type Answer = (request: Sent) => FixtureResponse;

/** The responses of each fixture file, or what picks one, by its path below the fixtures directory. */
export type Routes = Readonly<Record<string, readonly FixtureResponse[] | Answer>>;

/** A request the network answered: the fixture file that answered it, and the time it was sent. */
export interface Sending extends Sent {
  readonly file: string;
  readonly at: number;
}

export interface FixtureNetwork {
  readonly fetch: typeof globalThis.fetch;
  /** The fixture files that a request asked for and that do not exist, in the order they were asked for. */
  readonly missing: () => readonly string[];
  /** The requests sent so far, in the order they were sent. */
  readonly sent: () => readonly Sending[];
  /** True while a request has no response yet. */
  readonly busy: () => boolean;
}

/** The statuses the Fetch standard sends without a body. A `Response` with one of them and a body throws. */
const nullBody = new Set([204, 205, 304]);

function responseOf({ status, headers = {}, body }: FixtureResponse): Response {
  if (nullBody.has(status)) return new Response(null, { status, headers });
  if (typeof body === 'string') return new Response(body, { status, headers });
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

/**
 * A network that answers each request from the fixture file its header names, or from `fallback` when it names none.
 * Each file's responses go out in order, and the last one again after the end. A request for a file that has no
 * responses is answered with status 500 and noted in `missing`. `now` gives the time each request is sent at.
 */
export function fixtureNetwork(routes: Routes, fallback: string, now: () => number): FixtureNetwork {
  const used = new Map<string, number>();
  const missing: string[] = [];
  const sent: Sending[] = [];
  const network = mockFetch((request) => {
    const file = request.headers.get(fixtureHeader) ?? fallback;
    sent.push({ ...request, file, at: now() });
    const responses = routes[file] ?? [];
    const index = used.get(file) ?? 0;
    used.set(file, index + 1);
    const response =
      typeof responses === 'function' ? responses(request) : responses[Math.min(index, responses.length - 1)];
    if (response !== undefined) return responseOf(response);
    if (!missing.includes(file)) missing.push(file);
    return new Response('No fixture answers this request.', { status: 500 });
  });
  let open = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    open += 1;
    try {
      return await network.fetch(input, init);
    } finally {
      open -= 1;
    }
  };
  return { fetch, missing: () => [...missing], sent: () => [...sent], busy: () => open > 0 };
}
