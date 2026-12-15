import { expect, test, vi } from 'vitest';
import { bounded } from '../../../src/runtime/bounded.js';
import { fakeClock } from '../../support/fake-clock.js';

const never = () => new Promise<never>(() => undefined);

test('work that the caller ends is aborted, and not timed out', async () => {
  const caller = new AbortController();
  const ended = bounded(fakeClock(), { timeoutMs: 100, signal: caller.signal }, never);
  caller.abort();
  expect(await ended).toEqual({ kind: 'aborted' });
});

test('work that the caller ended before does not start', async () => {
  const work = vi.fn(async () => 1);
  const ended = await bounded(fakeClock(), { timeoutMs: 100, signal: AbortSignal.abort() }, work);
  expect(ended).toEqual({ kind: 'aborted' });
  expect(work).not.toHaveBeenCalled();
});
