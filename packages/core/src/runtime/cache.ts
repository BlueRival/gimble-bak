import type { Outcome } from '../contract/outcome.js';
import type { Clock } from '../contract/services.js';

export interface CacheSettings<K, T> {
  readonly ttlMs: number;
  readonly clock: Clock;
  readonly load: (key: K) => Promise<Outcome<T>>;
}

/** Keeps loaded values for a while. Callers that want the same value at the same time share one load. */
export interface Cache<K, T> {
  get: (key: K) => Promise<Outcome<T>>;
  /** Whether `get` would answer now, without a load. */
  has: (key: K) => boolean;
  drop: (key: K) => void;
}

interface Entry<T> {
  readonly outcome: Promise<Outcome<T>>;
  /** Absent while the load runs. */
  readonly expiresAt?: number;
}

export function createCache<K, T>({ ttlMs, clock, load }: CacheSettings<K, T>): Cache<K, T> {
  const entries = new Map<K, Entry<T>>();

  const isFresh = ({ expiresAt }: Entry<T>): boolean => expiresAt === undefined || expiresAt > clock.now();

  /** Keeps a good answer and forgets a bad one, unless the entry was dropped or replaced in the meantime. */
  const settle = (key: K, entry: Entry<T>, arrived: boolean): void => {
    if (entries.get(key) !== entry) return;
    if (arrived) entries.set(key, { ...entry, expiresAt: clock.now() + ttlMs });
    else entries.delete(key);
  };

  const start = (key: K): Promise<Outcome<T>> => {
    const run = async (): Promise<Outcome<T>> => load(key);
    const entry: Entry<T> = { outcome: run() };
    entries.set(key, entry);
    // Added before any caller can wait, so the entry is settled by the time a caller goes on.
    entry.outcome.then(
      ({ ok }) => { settle(key, entry, ok); },
      () => { settle(key, entry, false); },
    );
    return entry.outcome;
  };

  return {
    get: (key) => {
      const entry = entries.get(key);
      return entry !== undefined && isFresh(entry) ? entry.outcome : start(key);
    },
    has: (key) => {
      const entry = entries.get(key);
      return entry?.expiresAt !== undefined && isFresh(entry);
    },
    drop: (key) => {
      entries.delete(key);
    },
  };
}
