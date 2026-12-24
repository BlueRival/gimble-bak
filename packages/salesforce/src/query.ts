// Reading records with SOQL, page by page, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_query.htm (GET query/?q=, and the
// nextRecordsUrl of a page, such as /services/data/v67.0/query/01gD0000002HU6KIAW-2000, read with no parameters)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_queryall.htm (GET queryAll/?q=,
// which also reads records that were deleted or merged away, until they leave the recycle bin)
import type { Page } from '@gimble/server';
import { type FieldsContext, fail, type HttpRequest, type Outcome } from '@gimble/server/connector';
import type { z } from 'zod';
import { given, rest } from './api.js';
import { classify } from './classify.js';
import { queryOf } from './vendor/query.js';

const nextRecords = /^\/services\/data\/v\d+\.\d+\/query\/[A-Za-z0-9-]+$/;

export const read = (url: string, operation: string): HttpRequest => ({
  method: 'GET',
  url,
  operation,
  retrySafe: true,
  auth: 'grant',
});

/** A query and the page of it to read: the first one, or the one a cursor names. */
interface Query {
  readonly operation: string;
  readonly soql: string;
  readonly cursor?: string;
}

/** The answer to a cursor that did not come from the list it is given to. */
export const foreignCursor = () =>
  fail('validation_failed', 'This cursor did not come from this list. Start the list again without it.', {
    issues: [{ path: 'cursor', message: 'Use the nextCursor of the page before.' }],
  });

/** The request of the first page of a query, or of the page a cursor names. */
function pageRequest(ctx: FieldsContext, { operation, soql, cursor }: Query): Outcome<HttpRequest> {
  if (cursor === undefined)
    return { ok: true, value: { ...read(rest(ctx.credentials, 'query'), operation), query: { q: soql } } };
  if (nextRecords.exec(cursor) === null) return foreignCursor();
  return { ok: true, value: read(given(ctx.credentials, cursor), operation) };
}

/** One page of the records a SOQL query finds. The cursor is the next records URL of the page before. */
export async function queryPage<Raw, Unified>(
  ctx: FieldsContext,
  query: Query,
  { schema, map }: { readonly schema: z.ZodType<Raw>; readonly map: (raw: Raw) => Unified },
): Promise<Outcome<Page<Unified>>> {
  const request = pageRequest(ctx, query);
  if (!request.ok) return request;
  const got = await ctx.http.json(request.value, queryOf(schema), classify);
  if (!got.ok) return got;
  const { records, nextRecordsUrl } = got.value.value;
  return { ok: true, value: { items: records.map(map), ...(nextRecordsUrl ? { nextCursor: nextRecordsUrl } : {}) } };
}

/** The first record a SOQL query finds, read in one call. */
export async function queryFirst<Raw>(
  ctx: FieldsContext,
  { operation, soql }: { readonly operation: string; readonly soql: string },
  schema: z.ZodType<Raw>,
): Promise<Outcome<Raw | undefined>> {
  const request = { ...read(rest(ctx.credentials, 'query'), operation), query: { q: soql } };
  const got = await ctx.http.json(request, queryOf(schema), classify);
  return got.ok ? { ok: true, value: got.value.value.records[0] } : got;
}

/** A query that is read in one call. */
interface WholeQuery {
  readonly operation: string;
  readonly soql: string;
  /** What the records are, for the message when there are too many. */
  readonly what: string;
  /** `queryAll` also reads deleted records, while the recycle bin holds them. */
  readonly resource?: 'query' | 'queryAll';
}

/** Every record a SOQL query finds, read in one call, or `unsupported` when there are more than one call returns. */
export async function queryEvery<Raw>(
  ctx: FieldsContext,
  { operation, soql, what, resource = 'query' }: WholeQuery,
  schema: z.ZodType<Raw>,
): Promise<Outcome<readonly Raw[]>> {
  const request = { ...read(rest(ctx.credentials, resource), operation), query: { q: soql } };
  const got = await ctx.http.json(request, queryOf(schema), classify);
  if (!got.ok) return got;
  const { records, nextRecordsUrl } = got.value.value;
  if (nextRecordsUrl) return fail('unsupported', `This account has more ${what} than this connection reads at once.`);
  return { ok: true, value: records };
}
