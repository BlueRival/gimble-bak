// The deal handlers: Pipedrive deals. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /deals: "all not archived deals"; GET
// /deals/archived: "all archived deals", the same query parameters; status "deleted": "deals that have been deleted
// up to 30 days ago")
// The docs do not say whether a delete changes `update_time`, so every deleted deal is listed, without `deletedAt`.
import { DeletedRecord, RemoteId, type Deal, type DealCreate, type DealUpdate, type ListQuery } from 'gimble';
import type { ObjectCapabilities, Page } from 'gimble';
import type { CallContext, DeletedQuery, ObjectHandler, Outcome } from 'gimble/connector';
import { z } from 'zod';
import { classify } from './classify.js';
import { readOnly, readWrite } from './features.js';
import { dealOf, dealSent } from './map/deal.js';
import { nextOf, recordHandlers, request } from './records.js';
import { VendorDeal } from './vendor/deal.js';
import { NextCursor } from './vendor/value.js';

const kind = { objectType: 'deal', schema: VendorDeal, read: dealOf, sent: dealSent } as const;
const handlers = recordHandlers<VendorDeal, Deal, DealUpdate>({ ...kind, path: 'deals' });
const archived = recordHandlers<VendorDeal, Deal, DealUpdate>({ ...kind, path: 'deals/archived' });

/** The start of a cursor into the archived deals, which follow the others when they are asked for. */
const inArchive = 'archived:';

/** One page of deals that are archived or not, from the vendor cursor `cursor` (the first page when absent). */
type PageOf<T> = (inArchived: boolean, cursor: string | undefined) => Promise<Outcome<Page<T>>>;

/** One page of the archived deals, from the cursor after `inArchive`. */
async function archivedPage<T>(read: PageOf<T>, rest: string): Promise<Outcome<Page<T>>> {
  const page = await read(true, rest === '' ? undefined : rest);
  if (!page.ok) return page;
  const { items, nextCursor } = page.value;
  return { ok: true, value: { items, ...nextOf(nextCursor === undefined ? undefined : inArchive + nextCursor) } };
}

/** One page of the deals that are not archived, then, when `archivedToo`, of the archived ones. */
async function bothLists<T>(
  read: PageOf<T>,
  cursor: string | undefined,
  archivedToo: boolean,
): Promise<Outcome<Page<T>>> {
  if (cursor?.startsWith(inArchive) === true) return archivedPage(read, cursor.slice(inArchive.length));
  const page = await read(false, cursor);
  if (!page.ok || !archivedToo || page.value.nextCursor !== undefined) return page;
  return { ok: true, value: { ...page.value, nextCursor: inArchive } };
}

/** The deals that are not archived, then, when asked for, the archived ones. */
function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<Deal>>> {
  const { cursor: _, ...rest } = query;
  const read: PageOf<Deal> = (inArchived, cursor) =>
    (inArchived ? archived : handlers).list(ctx, { ...rest, ...(cursor === undefined ? {} : { cursor }) });
  return bothLists(read, query.cursor, query.includeArchived === true);
}

const DeletedPage = z.looseObject({
  data: z.array(z.looseObject({ id: z.number().int() })).nullable(),
  additional_data: NextCursor,
});

/** The deleted deals of the last 30 days, the archived ones last. */
function listDeleted(ctx: CallContext, query: DeletedQuery): Promise<Outcome<Page<DeletedRecord>>> {
  const read: PageOf<DeletedRecord> = async (inArchived, cursor) => {
    const sent = {
      ...request(ctx, 'deal.list_deleted', inArchived ? 'deals/archived' : 'deals'),
      query: {
        status: 'deleted',
        limit: '500',
        sort_by: 'id',
        sort_direction: 'asc',
        ...(cursor === undefined ? {} : { cursor }),
      },
    };
    const got = await ctx.http.json(sent, DeletedPage, classify);
    if (!got.ok) return got;
    const { data, additional_data: more } = got.value.value;
    const items = (data ?? []).map(({ id }) => DeletedRecord.parse({ id: RemoteId.parse(String(id)) }));
    return { ok: true, value: { items, ...nextOf(more?.next_cursor) } };
  };
  return bothLists(read, query.cursor, true);
}

export const deals: ObjectHandler<Deal, DealCreate, DealUpdate> = {
  list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted,
};

/** What deals support. */
export const dealFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'reliable',
  searchFields: [],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays: 30,
  fields: {
    name: { ...readWrite, requiredOnCreate: true, clearable: false },
    amount: readWrite,
    probability: readWrite,
    closeDate: readWrite,
    lostReason: readWrite,
    companyId: readWrite,
    ownerId: readWrite,
    source: readOnly,
    pipelineId: { ...readWrite, clearable: false },
    stageId: { ...readWrite, clearable: false },
    outcome: readOnly,
    closedAt: readOnly,
    contactIds: readWrite,
    status: readOnly,
  },
};
