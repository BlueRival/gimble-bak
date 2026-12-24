// Zoho CRM deals as unified deals. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Deal_Name and Stage are mandatory, and Pipeline
// where the account has pipelines)
// How a deal ends follows from its stage, so every read of deals also reads the stages.
import type { Deal, DealCreate, DealUpdate, FieldKey, RemoteId } from '@gimble/server';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/server/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { dealOf, dealSent } from './map/deal.js';
import { dealStages, placeOf } from './pipeline.js';
import { recordHandlers } from './records.js';
import type { StageChoice } from './vendor/pipeline.js';

type Handler = Required<Pick<ObjectHandler<Deal, DealCreate, DealUpdate>, 'list' | 'get' | 'create' | 'update'>> &
  Pick<ObjectHandler<Deal, DealCreate, DealUpdate>, 'delete' | 'listDeleted'>;

const handlersWith = (stages: readonly StageChoice[]) =>
  recordHandlers<Deal, DealUpdate>({
    objectType: 'deal',
    module: 'Deals',
    read: (record, view) => dealOf(record, view, stages),
    sent: dealSent,
  });
/** The handlers of what needs no stages. */
const { save, remove, listDeleted } = handlersWith([]);

const list: Handler['list'] = async (ctx, query) => {
  const stages = await dealStages(ctx, 'deal.list');
  return stages.ok ? handlersWith(stages.value).list(ctx, query) : stages;
};

async function read(ctx: CallContext, id: RemoteId, fields?: readonly FieldKey[]): Promise<Outcome<Deal>> {
  const stages = await dealStages(ctx, 'deal.get');
  return stages.ok ? handlersWith(stages.value).get(ctx, id, fields) : stages;
}

const create: Handler['create'] = async (ctx, input) => {
  const place = await placeOf(ctx, 'deal.create', input);
  if (!place.ok) return place;
  const saved = await save(ctx, { changes: { ...input, ...place.value }, clear: [] });
  return saved.ok ? read(ctx, saved.value) : saved;
};

const update: Handler['update'] = async (ctx, id, { changes, options }) => {
  const saved = await save(ctx, { id, changes, clear: options.clear ?? [] });
  return saved.ok ? read(ctx, saved.value) : saved;
};

export const deals: Handler = {
  list,
  get: (ctx, id, { fields }) => read(ctx, id, fields),
  create,
  update,
  delete: (ctx, id) => remove(ctx, id),
  listDeleted,
};

const kept = { ...readWrite, clearable: false };

export const dealFeatures: FeatureOf<'deal'> = {
  modifiedSince: 'reliable',
  searchFields: [],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  fields: {
    name: { ...kept, requiredOnCreate: true },
    amount: readWrite,
    probability: readWrite,
    closeDate: readWrite,
    lostReason: readWrite,
    companyId: readWrite,
    ownerId: kept,
    source: readWrite,
    pipelineId: kept,
    stageId: kept,
    outcome: readOnly,
    closedAt: unreadable,
    contactIds: readWrite,
    status: unreadable,
  },
};
