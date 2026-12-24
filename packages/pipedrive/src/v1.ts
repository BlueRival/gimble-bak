// What the version 1 handlers share: the request and the offset pages. Written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /notes and /leads: start, limit,
// additional_data.pagination with more_items_in_collection and next_start)
import type { ListQuery } from '@gimble/server';
import { type CallContext, fail, type HttpRequest } from '@gimble/server/connector';
import { v1 } from './api.js';
import type { OffsetPages } from './vendor/value.js';

export const v1Request = (ctx: CallContext, operation: string, path: string): HttpRequest => ({
  method: 'GET',
  url: v1(ctx.credentials, path),
  operation,
  retrySafe: true,
  auth: 'grant',
});

/** The start of the next page, given only when Pipedrive says there are more records. */
export function nextStart(pages: OffsetPages): string | undefined {
  const pagination = pages?.pagination;
  const next = pagination?.more_items_in_collection === true ? pagination.next_start : undefined;
  return next === null || next === undefined ? undefined : String(next);
}

/** The answer to a cursor that is not an offset, so it cannot have come from a version 1 list. */
export const foreignCursor = () =>
  fail('validation_failed', 'This cursor did not come from this connection. Start the list without a cursor.');

/** The query of a list: offset pages, oldest change first from the start of the second when asked for changes. */
export function offsetQuery({ modifiedSince, cursor, pageSize }: ListQuery): Readonly<Record<string, string>> {
  return {
    start: cursor ?? '0',
    limit: String(pageSize ?? 100),
    sort: modifiedSince === undefined ? 'id ASC' : 'update_time ASC',
    ...(modifiedSince === undefined ? {} : { updated_since: `${modifiedSince.slice(0, 19)}Z` }),
  };
}
