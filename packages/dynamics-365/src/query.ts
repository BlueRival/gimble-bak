// Reading records, written from:
// webapi/query/page-results (odata.maxpagesize up to 5,000; @odata.nextLink is followed unchanged)
// webapi/query/select-columns (odata.include-annotations, for the table a lookup points to)
// webapi/query/filter-rows (a quote inside a text is written twice; In)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { JsonObject, Page } from '@gimble/server';
import { type CallContext, fail, type FieldsContext, type HttpRequest, type Outcome } from '@gimble/server/connector';
import type { z } from 'zod';
import { lookupPreference, rest } from './api.js';
import { classify } from './classify.js';
import { pageOf } from './vendor/record.js';

/** The text of a condition, in quotes. */
export const quoted = (value: string) => `'${value.replaceAll("'", "''")}'`;

const maxPage = 5000;

export const request = (ctx: Pick<CallContext, 'credentials'>, operation: string, path: string): HttpRequest => ({
  method: 'GET',
  url: rest(ctx.credentials, path),
  operation,
  retrySafe: true,
  auth: 'grant',
  headers: { prefer: lookupPreference },
});

export const sending = (base: HttpRequest, method: 'POST' | 'PATCH', body: JsonObject): HttpRequest => ({
  ...base,
  method,
  retrySafe: method === 'PATCH',
  body: { kind: 'json', value: body },
});

/** The options of a query, such as `$filter`. */
export type Query = Readonly<Record<string, string>>;

interface Wanted {
  readonly operation: string;
  /** The set to read, such as `accounts`. */
  readonly set: string;
  readonly query: Query;
  readonly cursor?: string | undefined;
  readonly pageSize?: number | undefined;
}

/** One page of a query. The cursor is the address of the page, which only counts when it is in the same set. */
export async function selectPage<T>(ctx: CallContext, wanted: Wanted, item: z.ZodType<T>): Promise<Outcome<Page<T>>> {
  const { operation, set, query, cursor, pageSize = maxPage } = wanted;
  const first = request(ctx, operation, set);
  if (cursor !== undefined && !cursor.startsWith(`${first.url}?`)) {
    return fail('validation_failed', 'This cursor did not come from this list.');
  }
  const place = cursor === undefined ? { query } : { url: cursor };
  const prefer = `odata.maxpagesize=${String(Math.min(pageSize, maxPage))},${lookupPreference}`;
  const got = await ctx.http.json({ ...first, ...place, headers: { prefer } }, pageOf(item), classify);
  if (!got.ok) return got;
  const { value: items, '@odata.nextLink': next } = got.value.value;
  return { ok: true, value: { items, ...(next ? { nextCursor: next } : {}) } };
}

/** The rows of a query that fits in one answer. */
export async function selectAll<T>(
  ctx: FieldsContext,
  { operation, set, query }: Omit<Wanted, 'cursor' | 'pageSize'>,
  item: z.ZodType<T>,
): Promise<Outcome<readonly T[]>> {
  const got = await ctx.http.json({ ...request(ctx, operation, set), query }, pageOf(item), classify);
  return got.ok ? { ok: true, value: got.value.value.value } : got;
}
