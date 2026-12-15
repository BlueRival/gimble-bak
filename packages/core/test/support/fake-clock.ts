import type { Clock } from '../../src/contract/services.js';

interface Sleeper {
  readonly ms: number;
  readonly at: number;
  readonly wake: () => void;
}

export interface FakeClock extends Clock {
  /** Moves the time and wakes the sleepers whose time has come, earliest first. */
  advance: (ms: number) => void;
  /** Resolves when something sleeps for exactly `ms`. */
  whenSleeping: (ms: number) => Promise<void>;
}

/** A clock that only moves when a test moves it. It starts at 2026-01-01T00:00:00Z. */
export function fakeClock(): FakeClock {
  let now = Date.parse('2026-01-01T00:00:00Z');
  let sleepers: readonly Sleeper[] = [];
  let watchers: readonly { readonly ms: number; readonly notify: () => void }[] = [];

  const notifyWatchers = (): void => {
    const sleeping = (ms: number) => sleepers.some((sleeper) => sleeper.ms === ms);
    watchers.filter(({ ms }) => sleeping(ms)).forEach(({ notify }) => { notify(); });
    watchers = watchers.filter(({ ms }) => !sleeping(ms));
  };

  return {
    now: () => now,
    sleep: (ms, signal) =>
      new Promise((resolve) => {
        if (signal?.aborted === true) { resolve(); return; }
        const wake = () => {
          sleepers = sleepers.filter((other) => other !== sleeper);
          signal?.removeEventListener('abort', wake);
          resolve();
        };
        const sleeper: Sleeper = { ms, at: now + ms, wake };
        sleepers = [...sleepers, sleeper];
        signal?.addEventListener('abort', wake);
        notifyWatchers();
      }),
    advance: (ms) => {
      now += ms;
      const due = sleepers.filter(({ at }) => at <= now);
      due.toSorted((a, b) => a.at - b.at).forEach(({ wake }) => { wake(); });
    },
    whenSleeping: (ms) =>
      new Promise((notify) => {
        watchers = [...watchers, { ms, notify }];
        notifyWatchers();
      }),
  };
}
