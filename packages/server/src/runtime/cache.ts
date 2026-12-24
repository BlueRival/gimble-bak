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

/** The settings of one cache, and the entries it keeps. */
interface Store<K, T> extends CacheSettings<K, T> {
  readonly entries: Map<K, Entry<T>>;
}

function isFresh<T>(clock: Clock, { expiresAt }: Entry<T>): boolean {
  return expiresAt === undefined || expiresAt > clock.now();
}

/** Keeps a good answer and forgets a bad one, unless the entry was dropped or replaced in the meantime. */
function settle<K, T>({ entries, clock, ttlMs }: Store<K, T>, key: K, settled: { entry: Entry<T>; arrived: boolean }) {
  const { entry, arrived } = settled;
  if (entries.get(key) !== entry) return;
  if (arrived) entries.set(key, { ...entry, expiresAt: clock.now() + ttlMs });
  else entries.delete(key);
}

function start<K, T>(store: Store<K, T>, key: K): Promise<Outcome<T>> {
  const run = async (): Promise<Outcome<T>> => store.load(key);
  const entry: Entry<T> = { outcome: run() };
  store.entries.set(key, entry);
  // Added before any caller can wait, so the entry is settled by the time a caller goes on.
  entry.outcome.then(
    ({ ok }) => {
      settle(store, key, { entry, arrived: ok });
    },
    () => {
      settle(store, key, { entry, arrived: false });
    },
  );
  return entry.outcome;
}

export function createCache<K, T>(settings: CacheSettings<K, T>): Cache<K, T> {
  const { clock } = settings;
  const entries = new Map<K, Entry<T>>();
  const store: Store<K, T> = { ...settings, entries };

  return {
    get: (key) => {
      const entry = entries.get(key);
      return entry !== undefined && isFresh(clock, entry) ? entry.outcome : start(store, key);
    },
    has: (key) => {
      const entry = entries.get(key);
      return entry?.expiresAt !== undefined && isFresh(clock, entry);
    },
    drop: (key) => {
      entries.delete(key);
    },
  };
}
