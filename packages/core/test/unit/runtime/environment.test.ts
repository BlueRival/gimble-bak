import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../../../src/runtime/environment.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('systemClock.sleep', () => {
  it('returns at once and sets no timer when the signal is already aborted', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    controller.abort();
    await systemClock.sleep(60_000, controller.signal);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('wakes when the signal aborts, and leaves no timer behind', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const slept = systemClock.sleep(60_000, controller.signal);
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    await slept;
    expect(vi.getTimerCount()).toBe(0);
  });
});
