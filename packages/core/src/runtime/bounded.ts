import type { Clock } from '../contract/services.js';

export type Bounded<T> =
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'aborted' };

export interface Limit {
  readonly timeoutMs: number;
  readonly signal?: AbortSignal | undefined;
}

/**
 * Runs `work` until it is done, `timeoutMs` has passed or `signal` aborts, whichever is first. The signal that
 * `work` gets aborts in the last two cases.
 */
export async function bounded<T>(
  clock: Clock,
  { timeoutMs, signal }: Limit,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<Bounded<T>> {
  if (signal?.aborted === true) return { kind: 'aborted' };
  const stop = new AbortController();
  const either = signal === undefined ? stop.signal : AbortSignal.any([stop.signal, signal]);
  const ended = clock
    .sleep(timeoutMs, either)
    .then((): Bounded<T> => ({ kind: signal?.aborted === true ? 'aborted' : 'timeout' }));
  const done = work(either).then((value): Bounded<T> => ({ kind: 'done', value }));
  try {
    return await Promise.race([done, ended]);
  } finally {
    stop.abort();
  }
}
