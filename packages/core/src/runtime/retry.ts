import type { Classification } from '../contract/http.js';
import { fail, type Failure } from '../contract/outcome.js';
import type { ErrorCode } from '../model/errors.js';

const maxAttempts = 4;
const firstDelayMs = 500;
const longestDelayMs = 30_000;
const longestVendorDelayMs = 120_000;

const messages: Partial<Record<ErrorCode, string>> = {
  rate_limited: 'The CRM is receiving too many requests. Try again later.',
  quota_exhausted: 'The request quota of this CRM account is used up for now. Try again later.',
  timeout: 'The CRM did not answer in time.',
  unavailable: 'The CRM cannot be reached at the moment. Try again later.',
};
const otherMessage = 'The CRM could not handle the request at the moment. Try again later.';

export type Retry = Extract<Classification, { kind: 'retry' }>;

/** How long to wait before the next attempt, or undefined when there is none. The first attempt is 1. */
export function retryDelay(
  attempt: number,
  retrySafe: boolean,
  afterMs: number | undefined,
  fraction: () => number,
): number | undefined {
  if (!retrySafe || attempt >= maxAttempts) return undefined;
  if (afterMs !== undefined) return afterMs > longestVendorDelayMs ? undefined : afterMs;
  return Math.round(fraction() * Math.min(longestDelayMs, firstDelayMs * 2 ** (attempt - 1)));
}

/** The error for a request that is not tried again. */
export function gaveUp({ reason, afterMs, diagnostic }: Retry, retrySafe: boolean): Failure {
  const mayBeDone = !retrySafe && (reason === 'timeout' || reason === 'unavailable');
  const message = `${messages[reason] ?? otherMessage}${mayBeDone ? ' The change may have been made.' : ''}`;
  return {
    ...fail(reason, message, { retryable: true, ...(afterMs === undefined ? {} : { retryAfterMs: afterMs }) }),
    ...(diagnostic === undefined ? {} : { diagnostic }),
  };
}
