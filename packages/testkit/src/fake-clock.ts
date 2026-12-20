import type { Clock } from 'gimble/connector';

interface Sleeper {
  readonly ms: number;
  readonly at: number;
  readonly wake: () => void;
}

interface Watcher {
  readonly ms: number;
  readonly notify: () => void;
}

export interface FakeClock extends Clock {
  /** Moves the time and wakes the sleepers whose time has come, earliest first. */
  advance: (ms: number) => void;
  /** Resolves when something sleeps for exactly `ms`. */
  whenSleeping: (ms: number) => Promise<void>;
}

const start = Date.parse('2026-01-01T00:00:00Z');

class ManualClock implements FakeClock {
  #now = start;
  #sleepers: readonly Sleeper[] = [];
  #watchers: readonly Watcher[] = [];

  readonly now = (): number => this.#now;

  readonly sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      if (signal?.aborted === true) {
        resolve();
        return;
      }
      const wake = (): void => {
        this.#sleepers = this.#sleepers.filter((other) => other !== sleeper);
        signal?.removeEventListener('abort', wake);
        resolve();
      };
      const sleeper: Sleeper = { ms, at: this.#now + ms, wake };
      this.#sleepers = [...this.#sleepers, sleeper];
      signal?.addEventListener('abort', wake);
      this.#notifyWatchers();
    });

  readonly advance = (ms: number): void => {
    this.#now += ms;
    const due = this.#sleepers.filter(({ at }) => at <= this.#now);
    due
      .toSorted((a, b) => a.at - b.at)
      .forEach(({ wake }) => {
        wake();
      });
  };

  readonly whenSleeping = (ms: number): Promise<void> =>
    new Promise((notify) => {
      this.#watchers = [...this.#watchers, { ms, notify }];
      this.#notifyWatchers();
    });

  #notifyWatchers(): void {
    const sleeping = (ms: number): boolean => this.#sleepers.some((sleeper) => sleeper.ms === ms);
    this.#watchers
      .filter(({ ms }) => sleeping(ms))
      .forEach(({ notify }) => {
        notify();
      });
    this.#watchers = this.#watchers.filter(({ ms }) => !sleeping(ms));
  }
}

/** A clock that only moves when a test moves it. It starts at 2026-01-01T00:00:00Z. */
export function fakeClock(): FakeClock {
  return new ManualClock();
}
