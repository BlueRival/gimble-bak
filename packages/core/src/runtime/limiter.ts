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

/** Counts in memory. Kept private: callers get the `Limiter` interface from `createLimiter`. */
class MemoryLimiter implements Limiter {
  readonly #clock: Clock;
  readonly #windows = new Map<string, Window>();
  readonly #active = new Map<string, number>();
  #waiters: readonly Waiter[] = [];
  #alarm = new AbortController();
  #sweptAt: number;

  constructor(clock: Clock) {
    this.#clock = clock;
    this.#sweptAt = clock.now();
  }

  /** A property, not a method, so that it keeps working when a caller takes it off the limiter. */
  readonly acquire: Limiter['acquire'] = (limits, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve(undefined);
        return;
      }
      this.#sweep();
      const leave = () => {
        this.#waiters = this.#waiters.filter((other) => other !== waiter);
        this.#startWaiters();
        resolve(undefined);
      };
      const start = () => {
        signal.removeEventListener('abort', leave);
        resolve(this.#releaseOnce(limits));
      };
      const waiter: Waiter = { limits, start };
      signal.addEventListener('abort', leave, { once: true });
      this.#waiters = [...this.#waiters, waiter];
      this.#startWaiters();
    });

  #recentStarts(key: string, windowMs: number): readonly number[] {
    const now = this.#clock.now();
    return this.#windows.get(key)?.starts.filter((start) => start + windowMs > now) ?? [];
  }

  /** How long until a rate limit has room. Zero when it has room now. */
  #waitMs({ key, limit, windowMs }: RateLimit): number {
    const starts = this.#recentStarts(key, windowMs);
    const blocking = starts.at(-limit);
    return blocking === undefined || starts.length < limit ? 0 : blocking + windowMs - this.#clock.now();
  }

  #hasRoom(limit: Limit): boolean {
    return limit.kind === 'rate' ? this.#waitMs(limit) === 0 : (this.#active.get(limit.key) ?? 0) < limit.limit;
  }

  #take(limit: Limit): void {
    if (limit.kind === 'concurrency') {
      this.#active.set(limit.key, (this.#active.get(limit.key) ?? 0) + 1);
      return;
    }
    const { key, windowMs } = limit;
    this.#windows.set(key, { windowMs, starts: [...this.#recentStarts(key, windowMs), this.#clock.now()] });
  }

  #giveBack(limits: readonly Limit[]): void {
    for (const { key, kind } of limits) {
      if (kind !== 'concurrency') continue;
      const left = (this.#active.get(key) ?? 1) - 1;
      if (left === 0) this.#active.delete(key);
      else this.#active.set(key, left);
    }
  }

  /** Starts every waiter that fits, in the order they came, and wakes up again when the next one may fit. */
  #startWaiters(): void {
    this.#alarm.abort();
    this.#waiters = this.#waiters.filter(({ limits, start }) => {
      if (!limits.every((limit) => this.#hasRoom(limit))) return true;
      for (const limit of limits) this.#take(limit);
      start();
      return false;
    });
    this.#wakeForNext();
  }

  /** Sets the alarm for when the first rate limit that holds a waiter back has room again. */
  #wakeForNext(): void {
    const rates = this.#waiters.flatMap(({ limits }) => limits.filter((limit) => limit.kind === 'rate'));
    const next = Math.min(...rates.map((limit) => this.#waitMs(limit)).filter((ms) => ms > 0));
    if (next === Infinity) return;
    const current = new AbortController();
    this.#alarm = current;
    void this.#clock.sleep(next, current.signal).then(() => {
      if (!current.signal.aborted) this.#startWaiters();
    });
  }

  #sweep(): void {
    if (this.#clock.now() - this.#sweptAt < sweepEveryMs) return;
    this.#sweptAt = this.#clock.now();
    for (const [key, { windowMs }] of this.#windows) {
      if (this.#recentStarts(key, windowMs).length === 0) this.#windows.delete(key);
    }
  }

  #releaseOnce(limits: readonly Limit[]): () => void {
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.#giveBack(limits);
      this.#startWaiters();
    };
  }
}

/**
 * Makes a limiter that counts in memory. Pass one limiter to every handle of the same CRM account in this process, so
 * that they share its limits.
 */
export function createLimiter({ clock = systemClock }: { readonly clock?: Clock } = {}): Limiter {
  return new MemoryLimiter(clock);
}
