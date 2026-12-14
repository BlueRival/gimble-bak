import { describe, expect, test } from 'vitest';
import type { Limit, Limiter } from '../../../src/contract/services.js';
import { createLimiter } from '../../../src/runtime/limiter.js';
import { fakeClock } from '../../support/fake-clock.js';

const perSecond = (key: string, limit: number): Limit => ({ key, kind: 'rate', limit, windowMs: 1000 });
const atOnce = (key: string, limit: number): Limit => ({ key, kind: 'concurrency', limit });

/** Asks for a place and writes the name down when it is given. */
function asking(limiter: Limiter) {
  const started: string[] = [];
  const ask = (name: string, limits: readonly Limit[], signal = new AbortController().signal) =>
    limiter.acquire(limits, signal).then((release) => {
      started.push(release === undefined ? `${name} left` : name);
      return release;
    });
  return { started, ask };
}

describe('rate limits', () => {
  test('a request over the limit waits until the oldest one leaves the sliding window', async () => {
    const clock = fakeClock();
    const { started, ask } = asking(createLimiter({ clock }));
    await ask('first', [perSecond('a', 2)]);
    clock.advance(400);
    await ask('second', [perSecond('a', 2)]);
    const third = ask('third', [perSecond('a', 2)]);
    const fourth = ask('fourth', [perSecond('a', 2)]);

    await clock.whenSleeping(600);
    clock.advance(600);
    await third;
    expect(started).toEqual(['first', 'second', 'third']);

    await clock.whenSleeping(400);
    clock.advance(400);
    await fourth;
    expect(started).toEqual(['first', 'second', 'third', 'fourth']);
  });

  test('a request that waits for a narrow limit does not hold back one that only needs the wide limit', async () => {
    const clock = fakeClock();
    const { started, ask } = asking(createLimiter({ clock }));
    await ask('search', [perSecond('all', 9), perSecond('search', 1)]);
    const blocked = ask('search again', [perSecond('all', 9), perSecond('search', 1)]);
    await ask('list', [perSecond('all', 9)]);
    expect(started).toEqual(['search', 'list']);

    clock.advance(1000);
    await blocked;
  });
});

describe('rate limits over a long time', () => {
  test('a start counts until its own window is over, also when that is longer than a minute', async () => {
    const clock = fakeClock();
    const { started, ask } = asking(createLimiter({ clock }));
    const perHour: Limit = { key: 'a', kind: 'rate', limit: 1, windowMs: 3_600_000 };
    await ask('first', [perHour]);
    clock.advance(60_000);
    await ask('other', [perSecond('b', 1)]);
    const second = ask('second', [perHour]);
    await clock.whenSleeping(3_540_000);
    expect(started).toEqual(['first', 'other']);
    clock.advance(3_540_000);
    await second;
    expect(started).toEqual(['first', 'other', 'second']);
  });
});

describe('concurrency limits', () => {
  test('a place given back goes to the one that waits longest, and giving it back twice counts once', async () => {
    const { started, ask } = asking(createLimiter({ clock: fakeClock() }));
    const release = await ask('first', [atOnce('a', 1)]);
    const second = ask('second', [atOnce('a', 1)]);
    const third = ask('third', [atOnce('a', 1)]);

    release?.();
    release?.();
    const releaseSecond = await second;
    expect(started).toEqual(['first', 'second']);

    releaseSecond?.();
    await third;
  });
});

describe('waiting', () => {
  test('a waiter that gives up takes no place', async () => {
    const { started, ask } = asking(createLimiter({ clock: fakeClock() }));
    const release = await ask('first', [atOnce('a', 1)]);
    const patience = new AbortController();
    const second = ask('second', [atOnce('a', 1)], patience.signal);
    patience.abort();
    await second;
    const third = ask('third', [atOnce('a', 1)]);
    release?.();
    await third;

    expect(started).toEqual(['first', 'second left', 'third']);
    expect(await ask('late', [], patience.signal)).toBeUndefined();
  });

  test('two keys do not share counts', async () => {
    const { started, ask } = asking(createLimiter({ clock: fakeClock() }));
    await ask('one', [perSecond('a', 1)]);
    await ask('other', [perSecond('b', 1)]);

    expect(started).toEqual(['one', 'other']);
  });
});
