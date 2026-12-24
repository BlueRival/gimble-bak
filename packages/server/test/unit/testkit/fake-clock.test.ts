import { describe, expect, it } from 'vitest';
import { fakeClock } from '@gimble/server/testkit';

describe('fakeClock', () => {
  it('starts at a fixed time and moves only when advanced', () => {
    const clock = fakeClock();
    expect(new Date(clock.now()).toISOString()).toBe('2026-01-01T00:00:00.000Z');
    clock.advance(1500);
    expect(clock.now() - Date.parse('2026-01-01T00:00:00Z')).toBe(1500);
  });

  it('wakes sleepers in the order of their time, not the order they slept', async () => {
    const clock = fakeClock();
    const woke: string[] = [];
    const late = clock.sleep(200).then(() => woke.push('late'));
    const early = clock.sleep(100).then(() => woke.push('early'));
    clock.advance(200);
    await Promise.all([late, early]);
    expect(woke).toEqual(['early', 'late']);
  });

  it('keeps a sleeper waiting until its whole time has passed', async () => {
    const clock = fakeClock();
    let awake = false;
    const sleeping = clock.sleep(100).then(() => {
      awake = true;
    });
    clock.advance(99);
    await Promise.resolve();
    expect(awake).toBe(false);
    clock.advance(1);
    await sleeping;
    expect(awake).toBe(true);
  });

  it('ends a sleep when its signal aborts, also one aborted before it started', async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const sleeping = clock.sleep(1000, controller.signal);
    controller.abort();
    await sleeping;
    await clock.sleep(1000, controller.signal);
    expect(clock.now() - Date.parse('2026-01-01T00:00:00Z')).toBe(0);
  });

  it('tells when something sleeps for a given time, whether it starts before or after the question', async () => {
    const clock = fakeClock();
    void clock.sleep(50);
    await clock.whenSleeping(50);
    const asked = clock.whenSleeping(70);
    void clock.sleep(70);
    await asked;
    clock.advance(70);
  });
});
