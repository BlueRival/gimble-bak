import { describe, expect, it } from 'vitest';
import { fail, type Outcome } from '../../../src/contract/outcome.js';
import type { Page } from '../../../src/model/operations.js';
import { maxPages, walkPages } from '../../../src/runtime/pages.js';

const endless = async () => fail('internal', 'endless');

/** Walks pages made by `pageAt`, and returns what came out with the cursors that were asked for. */
async function walk(pageAt: (index: number) => Outcome<Page<number>>) {
  const cursors: (string | undefined)[] = [];
  const results: Outcome<number>[] = [];
  const load = async (cursor: string | undefined) => {
    cursors.push(cursor);
    return pageAt(cursors.length - 1);
  };
  for await (const result of walkPages(load, endless)) results.push(result);
  return { cursors, results };
}

const page = (items: readonly number[], nextCursor?: string): Outcome<Page<number>> => ({
  ok: true,
  value: { items, ...(nextCursor === undefined ? {} : { nextCursor }) },
});

describe('walkPages', () => {
  it('gives the items of every page in order, an empty page included', async () => {
    const pages = [page([1, 2], 'a'), page([], 'b'), page([3])];
    const { cursors, results } = await walk((index) => pages[index] ?? page([]));
    expect(cursors).toEqual([undefined, 'a', 'b']);
    expect(results).toEqual([1, 2, 3].map((value) => ({ ok: true, value })));
  });

  it('ends after the first error', async () => {
    const { cursors, results } = await walk((index) => (index === 0 ? page([1], 'a') : fail('timeout', 'late')));
    expect(cursors).toHaveLength(2);
    expect(results).toEqual([{ ok: true, value: 1 }, fail('timeout', 'late')]);
  });

  it('ends with an error when a cursor comes back a second time', async () => {
    const { cursors, results } = await walk((index) => page([index], index % 2 === 0 ? 'a' : 'b'));
    expect(cursors).toEqual([undefined, 'a', 'b']);
    expect(results.at(-1)).toEqual(await endless());
  });

  it('ends with an error after the most pages allowed', async () => {
    const { cursors, results } = await walk((index) => page([], String(index)));
    expect(cursors).toHaveLength(maxPages);
    expect(results).toEqual([await endless()]);
  });

  it('loads a page only when its items are asked for', async () => {
    let loads = 0;
    const load = async () => {
      loads += 1;
      return page([loads], String(loads));
    };
    const walker = walkPages(load, endless);
    await walker.next();
    expect(loads).toBe(1);
    await walker.return(undefined);
    expect(loads).toBe(1);
  });
});
