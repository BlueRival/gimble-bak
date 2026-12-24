import { describe, expect, test } from 'vitest';
import { replayClock } from '../../../src/testkit/replay-clock.js';

const start = Date.parse('2026-01-01T00:00:00Z');

describe('replayClock', () => {
  test('wakes a sleeper that nothing else ends, and moves the time to its end', async () => {
    const clock = replayClock(() => false);
    await clock.sleep(1500);
    expect(clock.now()).toBe(start + 1500);
  });

  test('wakes sleepers earliest first, whatever order they started in', async () => {
    const clock = replayClock(() => false);
    const woke: number[] = [];
    await Promise.all(
      [3000, 1000, 2000].map(async (ms) => {
        await clock.sleep(ms);
        woke.push(clock.now() - start);
      }),
    );
    expect(woke).toEqual([1000, 2000, 3000]);
  });

  test('never ends a timeout while a request is open, even when the request takes several turns', async () => {
    let open = true;
    const clock = replayClock(() => open);
    const stop = new AbortController();
    const timeout = clock.sleep(30_000, stop.signal).then(() => (stop.signal.aborted ? 'answered' : 'timed out'));
    const request = (async () => {
      for (let turn = 0; turn < 5; turn += 1)
        await new Promise((next) => {
          setImmediate(next);
        });
      open = false;
      stop.abort();
    })();
    await request;
    expect(await timeout).toBe('answered');
    expect(clock.now()).toBe(start);
  });

  test('resolves at once a sleep whose signal has already aborted', async () => {
    const clock = replayClock(() => false);
    await clock.sleep(1000, AbortSignal.abort());
    expect(clock.now()).toBe(start);
  });
});
