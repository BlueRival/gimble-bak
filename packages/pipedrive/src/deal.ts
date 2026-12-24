// The deal handlers: Pipedrive deals. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /deals: "all not archived deals"; GET
// /deals/archived: "all archived deals", the same query parameters; status "deleted": "deals that have been deleted
// up to 30 days ago"; GET /deals/search: "only full exact matches", "not case sensitive", limit up to 100)
// The docs do not say whether a delete changes `update_time`, so every deleted deal is listed, without `deletedAt`.
import { DeletedRecord, RemoteId, type Deal, type DealCreate, type DealUpdate, type ListQuery } from '@gimble/server';
import type { Page, SearchQuery } from '@gimble/server';
import {
  type CallContext,
  type DeletedQuery,
  fail,
  type FeatureOf,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from '@gimble/server/connector';
import { z } from 'zod';
import { classify } from './classify.js';
import { readOnly, readWrite } from './features.js';
import { dealOf, dealSent, newDealSent } from './map/deal.js';
import { closedStageOf } from './map/stage.js';
import { bothLists, type PageOf } from './archive.js';
import { nextOf, recordHandlers, request } from './records.js';
import { DealSearch, VendorDeal } from './vendor/deal.js';
import { NextCursor } from './vendor/value.js';

type Fields = readonly string[];
interface UpdateOf {
  readonly changes: DealUpdate;
  readonly options: { readonly clear?: Fields };
}

/** The most hits on one page of a search. */
const maxSearch = 100;

const kind = { objectType: 'deal', schema: VendorDeal, read: dealOf, sent: dealSent, sentNew: newDealSent } as const;
const handlers = recordHandlers<VendorDeal, Deal, DealUpdate>({ ...kind, path: 'deals' });
const archived = recordHandlers<VendorDeal, Deal, DealUpdate>({ ...kind, path: 'deals/archived' });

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

/** Finds the deals with exactly the title asked for. The vendor match ignores case; this does not. */
async function search(ctx: CallContext, { field, value, cursor, pageSize }: SearchQuery): Promise<Outcome<Page<Deal>>> {
  if (field !== 'name') return fail('unsupported', 'This CRM searches deals by name only.');
  const query = {
    term: value,
    fields: 'title',
    exact_match: 'true',
    limit: String(Math.min(pageSize ?? maxSearch, maxSearch)),
    ...(cursor === undefined ? {} : { cursor }),
  };
  const got = await ctx.http.json({ ...request(ctx, 'deal.search', 'deals/search'), query }, DealSearch, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  const name = normalizeName(value);
  const hits = (data?.items ?? []).filter(({ item }) => normalizeName(item.title ?? '') === name);
  return handlers.found(ctx, { ids: hits.map(({ item }) => String(item.id)), next: nextOf(more?.next_cursor) });
}

/**
 * What to empty. Pipedrive refuses to empty the lost reason of a deal that is not lost, which has none, and drops it
 * itself when a deal is reopened or won.
 */
async function clearOf(ctx: CallContext, id: RemoteId, { changes, options }: UpdateOf): Promise<Outcome<Fields>> {
  const clear = options.clear ?? [];
  if (!clear.includes('lostReason')) return { ok: true, value: clear };
  const rest = clear.filter((field) => field !== 'lostReason');
  if (changes.stageId !== undefined) {
    return { ok: true, value: closedStageOf(changes.stageId)?.outcome === 'lost' ? clear : rest };
  }
  const current = await handlers.get(ctx, id, []);
  return current.ok ? { ok: true, value: current.value.outcome === 'lost' ? clear : rest } : current;
}

async function update(ctx: CallContext, id: RemoteId, edit: UpdateOf): Promise<Outcome<Deal>> {
  const clear = await clearOf(ctx, id, edit);
  return clear.ok ? handlers.update(ctx, id, { changes: edit.changes, clear: clear.value }) : clear;
}

export const deals: ObjectHandler<Deal, DealCreate, DealUpdate> = {
  list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update,
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted,
  search,
};

/** What deals support. */
export const dealFeatures: FeatureOf<'deal'> = {
  modifiedSince: 'reliable',
  searchFields: ['name'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays: 30,
  fields: {
    name: { ...readWrite, requiredOnCreate: true, clearable: false },
    amount: { ...readWrite, clearable: false },
    probability: readWrite,
    closeDate: readWrite,
    lostReason: readWrite,
    companyId: readWrite,
    ownerId: { ...readWrite, clearable: false },
    source: readOnly,
    pipelineId: { ...readWrite, clearable: false },
    stageId: { ...readWrite, clearable: false },
    outcome: readOnly,
    closedAt: readOnly,
    contactIds: readWrite,
    status: readOnly,
  },
};
