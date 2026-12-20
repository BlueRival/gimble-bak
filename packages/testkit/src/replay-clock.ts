import type { Clock } from 'gimble/connector';

interface Sleeper {
  readonly at: number;
  readonly wake: () => void;
}

class ReplayClock implements Clock {
  #now = Date.parse('2026-01-01T00:00:00Z');
  #sleepers: readonly Sleeper[] = [];
  #planned = false;
  readonly #busy: () => boolean;

  constructor(busy: () => boolean) {
    this.#busy = busy;
  }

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
        if (this.#sleepers.length > 0) this.#plan();
      };
      const sleeper: Sleeper = { at: this.#now + ms, wake };
      this.#sleepers = [...this.#sleepers, sleeper];
      signal?.addEventListener('abort', wake);
      this.#plan();
    });

  #plan(): void {
    if (this.#planned) return;
    this.#planned = true;
    setImmediate(() => {
      this.#settle();
    });
  }

  #settle(): void {
    this.#planned = false;
    if (this.#busy()) {
      this.#plan();
      return;
    }
    const [first] = this.#sleepers.toSorted((a, b) => a.at - b.at);
    if (first === undefined) return;
    this.#now = Math.max(this.#now, first.at);
    first.wake();
  }
}

/**
 * A clock for replaying fixtures. Time moves only when nothing else can: once every pending promise has run and
 * `busy` says no request is open, the earliest sleeper wakes and the time moves to its end. So a retry waits for no
 * one, and a timeout never ends a request that a fixture is still answering. It starts at 2026-01-01T00:00:00Z.
 *
 * Replay runs in memory, so "every pending promise has run" is the moment the event loop reaches its next turn.
 */
export function replayClock(busy: () => boolean): Clock {
  return new ReplayClock(busy);
}
