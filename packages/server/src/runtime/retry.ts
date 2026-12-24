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

/** An attempt that was refused. The first attempt is 1. `afterMs` is the wait the CRM asked for. */
export interface Refused {
  readonly attempt: number;
  readonly retrySafe: boolean;
  readonly afterMs: number | undefined;
}

/** The delay before attempt `attempt + 1`, before jitter: 500 ms, doubling, at most 30 s. The first attempt is 1. */
export function backoffMs(attempt: number): number {
  return Math.min(longestDelayMs, firstDelayMs * 2 ** (attempt - 1));
}

/** How long to wait before the next attempt, or undefined when there is none. */
export function retryDelay({ attempt, retrySafe, afterMs }: Refused, fraction: () => number): number | undefined {
  if (!retrySafe || attempt >= maxAttempts) return undefined;
  if (afterMs !== undefined) return afterMs > longestVendorDelayMs ? undefined : afterMs;
  return Math.round(fraction() * backoffMs(attempt));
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
