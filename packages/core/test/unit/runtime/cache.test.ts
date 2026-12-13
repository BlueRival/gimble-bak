import { expect, test } from 'vitest';
import { fail, type Outcome } from '../../../src/contract/outcome.js';
import { createCache } from '../../../src/runtime/cache.js';
import { fakeClock } from '../../support/fake-clock.js';

const ttlMs = 1000;

/** A cache whose loads end when the test says so. `loads` lists the key of every load. */
function setUp() {
  const clock = fakeClock();
  const loads: string[] = [];
  const endings: { give: (outcome: Outcome<string>) => void; break: (reason: Error) => void }[] = [];
  const cache = createCache<string, string>({
    ttlMs,
    clock,
    load: (key) => {
      loads.push(key);
      return new Promise((give, reject) => endings.push({ give, break: reject }));
    },
  });
  const ending = (index: number) => {
    const found = endings[index];
    if (found === undefined) throw new Error(`Load ${index} has not started`);
    return found;
  };
  return { clock, cache, loads, ending };
}

const value = (text: string) => ({ ok: true, value: text }) as const;

test('callers at the same time share one load, and later ones get what it gave', async () => {
  const { cache, loads, ending } = setUp();
  const both = Promise.all([cache.get('a'), cache.get('a')]);
  expect(cache.has('a')).toBe(false);
  ending(0).give(value('one'));
  expect(await both).toEqual([value('one'), value('one')]);
  expect(cache.has('a')).toBe(true);
  expect(await cache.get('a')).toEqual(value('one'));
  expect(loads).toEqual(['a']);
});

test('each key has a value of its own', async () => {
  const { cache, loads, ending } = setUp();
  const first = cache.get('a');
  const second = cache.get('b');
  ending(1).give(value('for b'));
  ending(0).give(value('for a'));
  expect(await first).toEqual(value('for a'));
  expect(await second).toEqual(value('for b'));
  expect(loads).toEqual(['a', 'b']);
});

test('a value is loaded again when its time is over, counted from when it arrived', async () => {
  const { clock, cache, loads, ending } = setUp();
  const first = cache.get('a');
  clock.advance(5000);
  ending(0).give(value('one'));
  await first;
  clock.advance(ttlMs - 1);
  expect(cache.has('a')).toBe(true);
  clock.advance(1);
  expect(cache.has('a')).toBe(false);
  const second = cache.get('a');
  ending(1).give(value('two'));
  expect(await second).toEqual(value('two'));
  expect(loads).toEqual(['a', 'a']);
});

test('a failed load is told to its callers and not kept', async () => {
  const { cache, loads, ending } = setUp();
  const failure = fail('unavailable', 'The CRM is down.');
  const first = cache.get('a');
  ending(0).give(failure);
  expect(await first).toEqual(failure);
  expect(cache.has('a')).toBe(false);
  void cache.get('a');
  expect(loads).toHaveLength(2);
});

test('a load that throws is passed on and not kept', async () => {
  const { cache, loads, ending } = setUp();
  const first = cache.get('a');
  ending(0).break(new Error('A bug'));
  await expect(first).rejects.toThrow('A bug');
  void cache.get('a');
  expect(loads).toHaveLength(2);
});

test('a dropped value is loaded again', async () => {
  const { cache, loads, ending } = setUp();
  const first = cache.get('a');
  ending(0).give(value('one'));
  await first;
  cache.drop('a');
  expect(cache.has('a')).toBe(false);
  void cache.get('a');
  expect(loads).toHaveLength(2);
});

test('a load that was dropped while it ran does not replace or remove the one after it', async () => {
  const { cache, loads, ending } = setUp();
  const old = cache.get('a');
  cache.drop('a');
  const next = cache.get('a');
  ending(0).give(value('old'));
  expect(await old).toEqual(value('old'));
  expect(cache.has('a')).toBe(false);
  ending(1).give(value('new'));
  expect(await next).toEqual(value('new'));
  expect(await cache.get('a')).toEqual(value('new'));
  expect(loads).toHaveLength(2);
});
