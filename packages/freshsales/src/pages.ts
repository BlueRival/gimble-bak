// How lists are paged, written from these sections of https://developers.freshworks.com/crm/api/:
// #pagination (page starts at 1, 25 records on a page)
// #list_all_contacts (a list goes through a view, whose id the filters address gives; sort and sort_type)
// #list_all_deals ("To fetch all deals", the view named Recent Deals)
// #list_all_task and #list_all_appointment (one filter in a request)
import type { ListQuery } from '@gimble/server';
import { type CallContext, fail, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { entry, invalid, text } from './map/record.js';
import { answerOf, request } from './request.js';
import { type Body, type Meta, pageOf, type Row, Views } from './vendor/record.js';

/** The records on a page. No parameter to change it is documented for these lists. */
const pageSize = 25;

/** One page of records, with the answer they came in. */
export interface Rows {
  readonly rows: readonly Row[];
  readonly body: Body;
  readonly nextCursor?: string;
}

/** What to list: the path of the records, what to read with them, and the name of the operation. */
export interface Listed {
  readonly path: string;
  readonly include: string;
  readonly operation: string;
}

export type Lister = (ctx: CallContext, listed: Listed, query: ListQuery) => Promise<Outcome<Rows>>;

/** A page of a list: the view or the filter it is in, its number, and the first record of the page before it. */
interface Place {
  readonly part: string;
  readonly page: number;
  readonly after?: string | undefined;
}

const cursorFormat = /^([a-z]+|\d+):([1-9]\d{0,8})(?::(\d{1,16}))?$/;

function placeOf(cursor: string): Place | undefined {
  const [, part, page, after] = cursorFormat.exec(cursor) ?? [];
  return part === undefined || page === undefined ? undefined : { part, page: Number(page), after };
}

const cursorOf = ({ part, page, after }: Place) =>
  [part, String(page), ...(after === undefined ? [] : [after])].join(':');

const foreignCursor = () => invalid('cursor', 'This cursor is not from this list. Start the list again without one.');

/** Whether there is a page after this one. An answer that does not say is followed until a page is empty. */
function hasMore({ page }: Place, count: number, { total, total_pages: pages }: Meta): boolean {
  if (count === 0) return false;
  if (typeof pages === 'number') return page < pages;
  return typeof total !== 'number' || (page - 1) * pageSize + count < total;
}

/**
 * The cursor of the page after this one, when there is one. An answer does not say which page it is, so a page that
 * starts with the same record as the one before is taken as that page again. The cursor then repeats, and core stops.
 */
function cursorAfter(place: Place, rows: readonly Row[], meta: Meta): string | undefined {
  const first = rows[0]?.id;
  if (first !== undefined && first === place.after) return cursorOf(place);
  return hasMore(place, rows.length, meta) ? cursorOf({ ...place, page: place.page + 1, after: first }) : undefined;
}

const pageOfRows = (ctx: CallContext, { path }: Listed, sent: HttpRequest) => answerOf(ctx, sent, pageOf(path));

const isAll = /^all\b/i;

/** The view of all records: the one named so, or the one the docs name for it. */
async function viewOfAll(
  ctx: CallContext,
  { path, operation }: Listed,
  documented: string | undefined,
): Promise<Outcome<string>> {
  const got = await answerOf(ctx, request(ctx, operation, `${path}/filters`), Views);
  if (!got.ok) return got;
  const { filters } = got.value;
  const found = filters.find(({ name }) => isAll.test(name.trim())) ?? filters.find(({ name }) => name === documented);
  if (found === undefined) return fail('unsupported', 'This CRM account has no view of all records to list.');
  return { ok: true, value: found.id };
}

/** The place a cursor names, or the first page of the view of all records. */
async function startOf(
  ctx: CallContext,
  listed: Listed,
  { cursor, documented }: { readonly cursor: string | undefined; readonly documented: string | undefined },
): Promise<Outcome<Place>> {
  if (cursor !== undefined) {
    const place = placeOf(cursor);
    return place && /^\d+$/.test(place.part) ? { ok: true, value: place } : foreignCursor();
  }
  const view = await viewOfAll(ctx, listed, documented);
  return view.ok ? { ok: true, value: { part: view.value, page: 1 } } : view;
}

/** Whether a record is older than the time asked for. One without a time counts as changed. */
const isOlder = (since: string | undefined) => (row: Row) =>
  since !== undefined && Date.parse(text(row, 'updated_at') ?? '') < Date.parse(since);

/**
 * Lists through the view of all records. Changes come newest first, up to the first record that is older than the time
 * asked for. A list of everything goes by creation, so that a change while it is read moves no record to another page.
 */
export const byView =
  (documented?: string): Lister =>
  async (ctx, listed, { cursor, modifiedSince }) => {
    const start = await startOf(ctx, listed, { cursor, documented });
    if (!start.ok) return start;
    const { part, page } = start.value;
    const sort = modifiedSince === undefined ? (['created_at', 'asc'] as const) : (['updated_at', 'desc'] as const);
    const query = { page: String(page), sort: sort[0], sort_type: sort[1], include: listed.include };
    const sent = { ...request(ctx, listed.operation, `${listed.path}/view/${part}`), query };
    const got = await pageOfRows(ctx, listed, sent);
    if (!got.ok) return got;
    const { rows, meta, body } = got.value;
    const kept = rows.filter((row) => !isOlder(modifiedSince)(row));
    const next = kept.length === rows.length ? cursorAfter(start.value, rows, meta) : undefined;
    return { ok: true, value: { rows: kept, body, ...entry('nextCursor', next) } };
  };

/** Lists through each filter in turn, since a request takes one. There is no order to ask for. */
export const byFilter =
  (filters: readonly [string, ...string[]]): Lister =>
  async (ctx, listed, { cursor, modifiedSince }) => {
    const place = cursor === undefined ? { part: filters[0], page: 1 } : placeOf(cursor);
    if (place === undefined || !filters.includes(place.part)) return foreignCursor();
    const { part, page } = place;
    const query = { filter: part, page: String(page), include: listed.include };
    const got = await pageOfRows(ctx, listed, { ...request(ctx, listed.operation, listed.path), query });
    if (!got.ok) return got;
    const { rows, meta, body } = got.value;
    const following = filters[filters.indexOf(part) + 1];
    const next = cursorAfter(place, rows, meta) ?? (following && cursorOf({ part: following, page: 1 }));
    return {
      ok: true,
      value: { rows: rows.filter((row) => !isOlder(modifiedSince)(row)), body, ...entry('nextCursor', next) },
    };
  };
