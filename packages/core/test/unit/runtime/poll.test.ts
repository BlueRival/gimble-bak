import { expect, test } from 'vitest';
import type { Clock } from '../../../src/contract/services.js';
import type { Outcome } from '../../../src/contract/outcome.js';
import { pollJob } from '../../../src/runtime/poll.js';

/** A clock whose sleep records the wait and moves the time at once; `during` runs inside each wait. */
function steppingClock(during: () => void = () => undefined) {
  const waits: number[] = [];
  let now = 0;
  const clock: Clock = {
    now: () => now,
    sleep: async (ms) => {
      waits.push(ms);
      now += ms;
      during();
    },
  };
  return { clock, waits };
}

/** A check that runs `rounds` times before it answers `done`. */
function jobOf(rounds: number, done: Outcome<{ readonly id: string }> = { ok: true, value: { id: '7' } }) {
  let calls = 0;
  const check = async (): Promise<Outcome<{ readonly id: string } | undefined>> => {
    calls += 1;
    return calls > rounds ? done : { ok: true, value: undefined };
  };
  return { check, calls: () => calls };
}

const open = new AbortController().signal;

test('answers at once, without a wait, when the job is done at the first check', async () => {
  const { clock, waits } = steppingClock();
  expect(await pollJob({ clock, signal: open }, jobOf(0).check)).toEqual({ ok: true, value: { id: '7' } });
  expect(waits).toEqual([]);
});

test('waits by the delays of the retry policy, without jitter, until the job is done', async () => {
  const { clock, waits } = steppingClock();
  const job = jobOf(8);
  expect(await pollJob({ clock, signal: open }, job.check)).toEqual({ ok: true, value: { id: '7' } });
  expect(waits).toEqual([500, 1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);
  expect(job.calls()).toBe(9);
});

test('passes on a failure of the check without asking again', async () => {
  const failed = { ok: false, error: { code: 'rejected', message: 'No.', retryable: false } } as const;
  const { clock } = steppingClock();
  const job = jobOf(2, failed);
  expect(await pollJob({ clock, signal: open }, job.check)).toEqual(failed);
  expect(job.calls()).toBe(3);
});

test('answers timeout, retryable, when the next wait would end past two minutes', async () => {
  const { clock, waits } = steppingClock();
  const job = jobOf(100);
  const got = await pollJob({ clock, signal: open }, job.check);
  expect(got).toMatchObject({ ok: false, error: { code: 'timeout', retryable: true } });
  expect(got.ok || got.error.message).toContain('may have been made');
  expect(waits.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(120_000);
  expect(job.calls()).toBe(waits.length + 1);
});

test('answers aborted, without another check, when the handle closes during a wait', async () => {
  const closing = new AbortController();
  const { clock, waits } = steppingClock(() => {
    closing.abort();
  });
  const job = jobOf(5);
  expect(await pollJob({ clock, signal: closing.signal }, job.check)).toMatchObject({
    ok: false,
    error: { code: 'aborted' },
  });
  expect(waits).toEqual([500]);
  expect(job.calls()).toBe(1);
});

test('does not check a job whose handle is closed already', async () => {
  const job = jobOf(0);
  const got = await pollJob({ clock: steppingClock().clock, signal: AbortSignal.abort() }, job.check);
  expect(got).toMatchObject({ ok: false, error: { code: 'aborted' } });
  expect(job.calls()).toBe(0);
});
