import type { Page } from '../model/operations.js';

/** More pages than any real list has. Reaching it means that the cursors of a connector lead nowhere. */
export const maxPages = 10_000;

interface Good<T> {
  readonly ok: true;
  readonly value: T;
}

/**
 * Gives every item of every page, and ends after the first error. `endless` makes the error for a list whose cursors
 * repeat or never end.
 */
export async function* walkPages<T, Bad extends { readonly ok: false }>(
  load: (cursor: string | undefined) => Promise<Good<Page<T>> | Bad>,
  endless: () => Promise<Bad>,
): AsyncGenerator<Good<T> | Bad, void, undefined> {
  const seen = new Set<string | undefined>();
  let cursor: string | undefined;
  while (!seen.has(cursor) && seen.size < maxPages) {
    seen.add(cursor);
    const page = await load(cursor);
    if (!page.ok) {
      yield page;
      return;
    }
    for (const value of page.value.items) yield { ok: true, value };
    cursor = page.value.nextCursor;
    if (cursor === undefined) return;
  }
  yield endless();
}
