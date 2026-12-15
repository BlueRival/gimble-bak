import type { Clock, Limit, Limiter } from '../contract/services.js';
import { systemClock } from './environment.js';

type RateLimit = Extract<Limit, { kind: 'rate' }>;

/** When the recent requests of one rate limit started, oldest first. */
interface Window {
  readonly windowMs: number;
  readonly starts: readonly number[];
}

interface Waiter {
  readonly limits: readonly Limit[];
  readonly start: () => void;
}

const sweepEveryMs = 60_000;

/**
 * Makes a limiter that counts in memory. Pass one limiter to every handle of the same CRM account in this process, so
 * that they share its limits.
 */
export function createLimiter({ clock = systemClock }: { readonly clock?: Clock } = {}): Limiter {
  const windows = new Map<string, Window>();
  const active = new Map<string, number>();
  let waiters: readonly Waiter[] = [];
  let alarm = new AbortController();
  let sweptAt = clock.now();

  const recentStarts = (key: string, windowMs: number): readonly number[] =>
    windows.get(key)?.starts.filter((start) => start + windowMs > clock.now()) ?? [];

  /** How long until a rate limit has room. Zero when it has room now. */
  const waitMs = ({ key, limit, windowMs }: RateLimit): number => {
    const starts = recentStarts(key, windowMs);
    const blocking = starts.at(-limit);
    return blocking === undefined || starts.length < limit ? 0 : blocking + windowMs - clock.now();
  };

  const hasRoom = (limit: Limit): boolean =>
    limit.kind === 'rate' ? waitMs(limit) === 0 : (active.get(limit.key) ?? 0) < limit.limit;

  const take = (limit: Limit): void => {
    if (limit.kind === 'concurrency') {
      active.set(limit.key, (active.get(limit.key) ?? 0) + 1);
      return;
    }
    const { key, windowMs } = limit;
    windows.set(key, { windowMs, starts: [...recentStarts(key, windowMs), clock.now()] });
  };

  const giveBack = (limits: readonly Limit[]): void => {
    for (const { key, kind } of limits) {
      if (kind !== 'concurrency') continue;
      const left = (active.get(key) ?? 1) - 1;
      if (left === 0) active.delete(key);
      else active.set(key, left);
    }
  };

  /** Starts every waiter that fits, in the order they came, and wakes up again when the next one may fit. */
  const startWaiters = (): void => {
    alarm.abort();
    waiters = waiters.filter(({ limits, start }) => {
      if (!limits.every(hasRoom)) return true;
      limits.forEach(take);
      start();
      return false;
    });
    const waits = waiters.flatMap(({ limits }) => limits.filter((limit) => limit.kind === 'rate').map(waitMs));
    const next = Math.min(...waits.filter((ms) => ms > 0));
    if (next === Infinity) return;
    const current = new AbortController();
    alarm = current;
    void clock.sleep(next, current.signal).then(() => {
      if (!current.signal.aborted) startWaiters();
    });
  };

  const sweep = (): void => {
    if (clock.now() - sweptAt < sweepEveryMs) return;
    sweptAt = clock.now();
    for (const [key, { windowMs }] of windows) {
      if (recentStarts(key, windowMs).length === 0) windows.delete(key);
    }
  };

  const releaseOnce = (limits: readonly Limit[]): (() => void) => {
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      giveBack(limits);
      startWaiters();
    };
  };

  return {
    acquire: (limits, signal) =>
      new Promise((resolve) => {
        if (signal.aborted) { resolve(undefined); return; }
        sweep();
        const leave = () => {
          waiters = waiters.filter((other) => other !== waiter);
          startWaiters();
          resolve(undefined);
        };
        const start = () => {
          signal.removeEventListener('abort', leave);
          resolve(releaseOnce(limits));
        };
        const waiter: Waiter = { limits, start };
        signal.addEventListener('abort', leave, { once: true });
        waiters = [...waiters, waiter];
        startWaiters();
      }),
  };
}
