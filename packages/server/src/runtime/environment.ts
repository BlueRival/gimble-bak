// The edge to the outside: the clock, randomness, the network, and what the operator listens to.
import { randomBytes } from 'node:crypto';
import type { Clock, Hooks, Logger } from '../contract/services.js';

/** What the application may replace. Every part is optional. */
export interface Runtime {
  /** Defaults to `globalThis.fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /** Defaults to the clock of the system. */
  readonly clock?: Clock;
  /** Defaults to no output. */
  readonly logger?: Logger;
  readonly hooks?: Hooks;
}

export interface Random {
  /** 256 random bits as 43 characters that are safe in a URL. */
  id: () => string;
  /** A number from 0 up to 1. */
  fraction: () => number;
}

export interface Environment {
  readonly fetch: typeof globalThis.fetch;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly hooks: Hooks;
  readonly random: Random;
}

// Node fires a timer at once when its delay is longer than this.
const longestTimerMs = 2 ** 31 - 1;

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      if (signal?.aborted === true) {
        resolve();
        return;
      }
      const wake = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', wake);
        resolve();
      };
      const timer = setTimeout(wake, Math.min(ms, longestTimerMs));
      signal?.addEventListener('abort', wake);
    }),
};

const systemRandom: Random = {
  id: () => randomBytes(32).toString('base64url'),
  fraction: () => Math.random(),
};

const ignore = () => undefined;
const silentLogger: Logger = { debug: ignore, info: ignore, warn: ignore, error: ignore };

export function createEnvironment(runtime: Runtime): Environment {
  return {
    // Looked up at each call, so the application can replace the global one later.
    fetch: runtime.fetch ?? ((...request) => globalThis.fetch(...request)),
    clock: runtime.clock ?? systemClock,
    logger: runtime.logger ?? silentLogger,
    hooks: runtime.hooks ?? {},
    random: systemRandom,
  };
}
