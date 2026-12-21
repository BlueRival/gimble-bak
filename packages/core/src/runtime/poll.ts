import type { CallContext } from '../contract/connector.js';
import type { Outcome } from '../contract/outcome.js';
import { aborted } from './http.js';
import { backoffMs, gaveUp } from './retry.js';

/** The longest a job is waited for, from the first check. */
const jobWaitMs = 120_000;

/**
 * Waits for a job of the CRM: calls `check` until it returns a value or a failure, waiting between calls by the delays
 * of the retry policy without jitter. One caller asks about one job, so there is nothing to spread. Answers `timeout`
 * when the next wait would end past the longest wait, and `aborted` when the handle closes.
 */
export async function pollJob<T extends object>(
  { clock, signal }: Pick<CallContext, 'clock' | 'signal'>,
  check: () => Promise<Outcome<T | undefined>>,
): Promise<Outcome<T>> {
  const end = clock.now() + jobWaitMs;
  for (let attempt = 1; !signal.aborted; attempt += 1) {
    const checked = await check();
    if (!checked.ok) return checked;
    if (checked.value !== undefined) return { ok: true, value: checked.value };
    const wait = backoffMs(attempt);
    if (clock.now() + wait > end) return gaveUp({ kind: 'retry', reason: 'timeout' }, false);
    await clock.sleep(wait, signal);
  }
  return aborted;
}
