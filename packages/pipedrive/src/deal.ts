// The deal handlers: Pipedrive deals. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /deals: "all not archived deals"; GET
// /deals/archived: "all archived deals", the same query parameters)
import type { Deal, DealCreate, DealUpdate, ListQuery, ObjectCapabilities, Page } from 'gimble';
import type { CallContext, ObjectHandler, Outcome } from 'gimble/connector';
import { readOnly, readWrite } from './features.js';
import { dealOf, dealSent } from './map/deal.js';
import { recordHandlers } from './records.js';
import { VendorDeal } from './vendor/deal.js';

const kind = { objectType: 'deal', schema: VendorDeal, read: dealOf, sent: dealSent } as const;
const handlers = recordHandlers<VendorDeal, Deal, DealUpdate>({ ...kind, path: 'deals' });
const archived = recordHandlers<VendorDeal, Deal, DealUpdate>({ ...kind, path: 'deals/archived' });

/** The start of a cursor into the archived deals, which follow the others when they are asked for. */
const inArchive = 'archived:';

async function listArchived(ctx: CallContext, query: ListQuery, cursor: string): Promise<Outcome<Page<Deal>>> {
  const { cursor: _, ...rest } = query;
  const page = await archived.list(ctx, { ...rest, ...(cursor === '' ? {} : { cursor }) });
  if (!page.ok) return page;
  const { items, nextCursor } = page.value;
  return { ok: true, value: { items, ...(nextCursor === undefined ? {} : { nextCursor: inArchive + nextCursor }) } };
}

/** The deals that are not archived, then, when asked for, the archived ones. */
async function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<Deal>>> {
  if (query.cursor?.startsWith(inArchive) === true) {
    return listArchived(ctx, query, query.cursor.slice(inArchive.length));
  }
  const page = await handlers.list(ctx, query);
  if (!page.ok || query.includeArchived !== true || page.value.nextCursor !== undefined) return page;
  return { ok: true, value: { ...page.value, nextCursor: inArchive } };
}

export const deals: ObjectHandler<Deal, DealCreate, DealUpdate> = {
  list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
};

/** What deals support. */
export const dealFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'reliable',
  searchFields: [],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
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
