// Lists that keep archived records apart, as Pipedrive deals and leads do: the archived ones follow the others when
// they are asked for, through a cursor that starts with `archived:`.
import type { Page } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { nextOf } from './records.js';

/** The start of a cursor into the archived records, which follow the others when they are asked for. */
export const inArchive = 'archived:';

/** One page of records that are archived or not, from the vendor cursor `cursor` (the first page when absent). */
export type PageOf<T> = (inArchived: boolean, cursor: string | undefined) => Promise<Outcome<Page<T>>>;

/** One page of the archived records, from the cursor after `inArchive`. */
async function archivedPage<T>(read: PageOf<T>, rest: string): Promise<Outcome<Page<T>>> {
  const page = await read(true, rest === '' ? undefined : rest);
  if (!page.ok) return page;
  const { items, nextCursor } = page.value;
  return { ok: true, value: { items, ...nextOf(nextCursor === undefined ? undefined : inArchive + nextCursor) } };
}

/** One page of the records that are not archived, then, when `archivedToo`, of the archived ones. */
export async function bothLists<T>(
  read: PageOf<T>,
  cursor: string | undefined,
  archivedToo: boolean,
): Promise<Outcome<Page<T>>> {
  if (cursor?.startsWith(inArchive) === true) return archivedPage(read, cursor.slice(inArchive.length));
  const page = await read(false, cursor);
  if (!page.ok || !archivedToo || page.value.nextCursor !== undefined) return page;
  return { ok: true, value: { ...page.value, nextCursor: inArchive } };
}
