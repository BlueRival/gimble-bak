/** Checks 4, 5, 6, 7 and 10 on how one call fixture ran: what it sent, how it refreshed and waited, what it gave. */
import { isDeepStrictEqual } from 'node:util';
import type { CrmError } from '../index.js';
import type { Failure, JsonValue } from '../connector.js';
import { z } from 'zod';
import type { Sending } from './fixture-network.js';
import type { CallFixture } from './fixtures.js';
import type { Ended } from './run-call.js';

/** How a call fixture ran: how it ended, the requests it sent, and the refreshes during the call. */
/** An error as a message shows it: its code and its message. */
export const told = ({ code, message }: CrmError | Failure['error']) => `${code} ("${message}")`;

export interface CallRun {
  readonly ended: Ended;
  readonly sent: readonly Sending[];
  readonly refreshes: number;
}

const parts = ['method', 'url', 'query', 'body'] as const;

function bodyOf(text: string): JsonValue {
  try {
    return z.json().parse(JSON.parse(text));
  } catch {
    return text;
  }
}

/** Check 4: the first request of the call is the fixture's `request`, in each part the fixture gives. */
export function requestProblem({ request }: CallFixture, { sent: [first] }: CallRun): string | undefined {
  if (request === undefined) return undefined;
  if (first === undefined) return 'the handler should send a request and sent none.';
  const address = (url: URL) => `${url.origin}${url.pathname}`;
  const query = Object.fromEntries(first.url.searchParams);
  const got = { ...first, url: address(first.url), query, body: bodyOf(first.body) };
  const want = { ...request, url: address(new URL(request.url)) };
  for (const part of parts) {
    const expected = want[part];
    if (expected !== undefined && !isDeepStrictEqual(expected, got[part])) {
      return `the request's ${part} should be ${JSON.stringify(expected)} and was ${JSON.stringify(got[part])}.`;
    }
  }
  return undefined;
}

/** Check 7: a call whose fixture gives `customFields` returns a record with exactly those custom fields. */
export function customFieldsProblem({ expect }: CallFixture, { ended }: CallRun): string | undefined {
  if (!expect.ok || expect.customFields === undefined || typeof ended === 'string' || !ended.ok) return undefined;
  const want = JSON.stringify(expect.customFields);
  if (ended.record === undefined) return `its custom fields should be ${want} and it returned no record.`;
  const { customFields } = ended.record;
  if (isDeepStrictEqual(customFields, expect.customFields)) return undefined;
  return `its custom fields should be ${want} and were ${JSON.stringify(customFields)}.`;
}

const counted = (count: number, one: string, many: string) => `${String(count)} ${count === 1 ? one : many}`;

/** Check 5 on a connection with an OAuth grant: a call refused with `auth_required` refreshed once and tried again. */
export function refreshProblem({ ended, sent, refreshes }: CallRun): string | undefined {
  if (typeof ended === 'string' || ended.ok || ended.error.code !== 'auth_required') return undefined;
  if (refreshes === 1 && sent.length === 2) return undefined;
  const led = `${counted(refreshes, 'refresh', 'refreshes')} and ${counted(sent.length, 'request', 'requests')}`;
  return `a refused access token should lead to 1 refresh and 2 requests, and led to ${led}.`;
}

/** The wait a response asks for in its `Retry-After` header, when it gives a number of seconds. */
function askedWait(response: CallFixture['responses'][number] | undefined): number | undefined {
  const entry = Object.entries(response?.headers ?? {}).find(([name]) => name.toLowerCase() === 'retry-after');
  return entry !== undefined && /^\d+$/.test(entry[1]) ? Number(entry[1]) * 1000 : undefined;
}

/** Check 6: each retry after a response with a `Retry-After` of seconds waited exactly that long. */
export function rateProblem({ responses }: CallFixture, { sent }: CallRun): string | undefined {
  const waits: number[] = [];
  let previous: number | undefined;
  for (const { at } of sent) {
    if (previous !== undefined) waits.push(at - previous);
    previous = at;
  }
  const asked = waits.map((_, index) => askedWait(responses[Math.min(index, responses.length - 1)]));
  const wrong = asked.find((ms, index) => ms !== undefined && ms !== waits[index]);
  if (wrong === undefined) return undefined;
  return `a retry should wait ${String(wrong)} ms, as the response asked, and waited ${waits.join(', ')} ms.`;
}

/** The length of the shortest piece of a response that check vendor_leak looks for in an error. */
const pieceLength = 8;

/** The first piece of `text` that one of `bodies` also has. */
function pieceIn(text: string, bodies: readonly string[]): string | undefined {
  for (let at = 0; at + pieceLength <= text.length; at += 1) {
    const piece = text.slice(at, at + pieceLength);
    if (bodies.some((body) => body.includes(piece))) return piece;
  }
  return undefined;
}

/** Check 10: what of the vendor an error repeats, the connector's name or a piece of one of the fixture's responses. */
export function leakProblem({ responses }: CallFixture, { ended }: CallRun, name: string): string | undefined {
  if (typeof ended === 'string' || ended.ok) return undefined;
  const bodies = responses.map(({ body }) => (typeof body === 'string' ? body : JSON.stringify(body)));
  const { error }: { error: CrmError } = ended;
  for (const text of [error.message, ...(error.issues ?? []).map(({ message }) => message)]) {
    if (text.includes(name)) return `the error contains the connector's name "${name}".`;
    const piece = pieceIn(text, bodies);
    if (piece !== undefined) return `the error contains "${piece}" from a response of the fixture.`;
  }
  return undefined;
}
