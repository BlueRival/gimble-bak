// Deleted records, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-companies
// HubSpot lists archived records with `archived=true`, each with `archivedAt`. It has no filter on that time and does
// not say in what order the records come, so every archived record is read and the time is checked here.
import { DeletedRecord, type Page } from '@gimble/server';
import type { CallContext, Outcome } from '@gimble/server/connector';
import { classify } from './classify.js';
import { RecordPage, type VendorRecord } from './vendor/record.js';

/** The most records HubSpot returns on one page of a list. */
const maxPage = 100;

export interface Deleted {
  readonly url: string;
  readonly operation: string;
}

/** The record as a deletion, with its time when HubSpot gives one that can be read. */
function deletionOf({ id, archivedAt }: VendorRecord): { readonly record: DeletedRecord; readonly at: number } {
  const at = Date.parse(archivedAt ?? '');
  if (!Number.isFinite(at)) return { record: DeletedRecord.parse({ id }), at };
  return { record: DeletedRecord.parse({ id, deletedAt: new Date(at).toISOString() }), at };
}

/**
 * One page of the records deleted at or after `since`. A record without a readable time is kept, because a record
 * left out could never be learned of. A page can be empty and still have a next one.
 */
export async function deletedPage(
  ctx: CallContext,
  target: Deleted,
  { since, cursor }: { readonly since: string; readonly cursor?: string | undefined },
): Promise<Outcome<Page<DeletedRecord>>> {
  const query = {
    archived: 'true',
    limit: String(maxPage),
    properties: 'hs_object_id',
    ...(cursor === undefined ? {} : { after: cursor }),
  };
  const sent = { method: 'GET', url: target.url, operation: target.operation, retrySafe: true, auth: 'grant' } as const;
  const got = await ctx.http.json({ ...sent, query }, RecordPage, classify);
  if (!got.ok) return got;
  const from = Date.parse(since);
  const deletions = got.value.value.results.map(deletionOf);
  const items = deletions.filter(({ at }) => !Number.isFinite(at) || at >= from).map(({ record }) => record);
  const next = got.value.value.paging?.next?.after;
  return { ok: true, value: { items, ...(next === undefined ? {} : { nextCursor: next }) } };
}
