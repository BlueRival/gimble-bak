// Search and sync by time of change, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { Page } from '@gimble/server';
import { z } from 'zod';
import { decodeCursor, encodeCursor, type CallContext, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { classify } from './classify.js';
import { RecordPage, type VendorRecord } from './vendor/record.js';

/** The most records HubSpot returns on one page of a search. */
export const maxSearchPage = 200;
/** HubSpot answers 400 to a page that reaches past this many results of one search. */
const maxResults = 10_000;

export type Filter =
  | { readonly propertyName: string; readonly operator: 'EQ' | 'GTE'; readonly value: string }
  | { readonly propertyName: string; readonly operator: 'IN'; readonly values: readonly string[] };

export interface Search {
  readonly url: string;
  readonly operation: string;
  readonly filter: Filter;
  readonly properties: readonly string[];
  readonly limit: number;
  readonly after?: string;
  /** The property to sort the results by, smallest value first. */
  readonly ascendingBy?: string;
}

export interface Found {
  readonly results: readonly VendorRecord[];
  readonly after?: string;
}

/** Sends one search to `url` and returns its records and where the next page starts. */
export async function search(ctx: CallContext, query: Search): Promise<Outcome<Found>> {
  const { url, operation, filter, properties, limit, after, ascendingBy } = query;
  const body = {
    filterGroups: [{ filters: [filter] }],
    ...(ascendingBy === undefined ? {} : { sorts: [{ propertyName: ascendingBy, direction: 'ASCENDING' }] }),
    properties,
    limit,
    ...(after === undefined ? {} : { after }),
  };
  const sent: HttpRequest = {
    method: 'POST',
    url,
    operation,
    retrySafe: true,
    auth: 'grant',
    body: { kind: 'json', value: body },
  };
  const got = await ctx.http.json(sent, RecordPage, classify);
  if (!got.ok) return got;
  const next = got.value.value.paging?.next?.after;
  return { ok: true, value: { results: got.value.value.results, ...(next === undefined ? {} : { after: next }) } };
}

const Position = z.strictObject({ since: z.string().regex(/^\d+$/), after: z.string().min(1).exactOptional() });
type Position = z.infer<typeof Position>;

export interface Sync {
  readonly url: string;
  readonly operation: string;
  /** The property that holds the time of the last change. */
  readonly modifiedProperty: string;
  readonly properties: readonly string[];
  readonly limit: number;
}

/** Where a sync starts: from the instant asked for, or from the cursor a page before returned. */
function positionOf(modifiedSince: string, cursor: string | undefined): Outcome<Position> {
  if (cursor === undefined) return { ok: true, value: { since: String(Date.parse(modifiedSince)) } };
  return decodeCursor(cursor, Position);
}

/**
 * Where the page after this one starts. Before HubSpot's cap on one search, a new search starts from the last change
 * seen. Records changed at that instant come again; hosts upsert by id.
 */
function nextPosition({ since }: Position, { results, after }: Found, limit: number): Position | undefined {
  if (after === undefined) return undefined;
  const lastChange = Date.parse(results.at(-1)?.updatedAt ?? '');
  const restart = Number(after) + limit > maxResults && Number.isFinite(lastChange) && String(lastChange) !== since;
  return restart ? { since: String(lastChange) } : { since, after };
}

/** One page of the records changed at or after `modifiedSince`, oldest change first. */
export async function syncPage(
  ctx: CallContext,
  sync: Sync,
  where: { readonly modifiedSince: string; readonly cursor?: string | undefined },
): Promise<Outcome<Page<VendorRecord>>> {
  const position = positionOf(where.modifiedSince, where.cursor);
  if (!position.ok) return position;
  const { since, after } = position.value;
  const { modifiedProperty, ...rest } = sync;
  const filter = { propertyName: modifiedProperty, operator: 'GTE', value: since } as const;
  const query = { ...rest, filter, ascendingBy: modifiedProperty, ...(after === undefined ? {} : { after }) };
  const found = await search(ctx, query);
  if (!found.ok) return found;
  const next = nextPosition(position.value, found.value, sync.limit);
  const items = found.value.results;
  return { ok: true, value: { items, ...(next === undefined ? {} : { nextCursor: encodeCursor(next) }) } };
}
