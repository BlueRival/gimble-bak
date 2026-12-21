// Salesforce opportunities as unified deals. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_opportunity.htm (Name, StageName and CloseDate are required; an update of Amount is
// ignored when the opportunity has products, which HasOpportunityLineItem says; IsClosed and IsWon follow the stage;
// a deleted opportunity goes to the Recycle Bin and can be undeleted)
import { type Deal, type DealCreate, type DealUpdate, type ObjectCapabilities, RemoteId } from 'gimble';
import { type CallContext, fail, type ObjectHandler, type Outcome } from 'gimble/connector';
import { z } from 'zod';
import { salesforceId } from './api.js';
import { messages } from './classify.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { dealColumns, dealOf, dealSent } from './map/deal.js';
import { firstOpenStage } from './map/pipeline.js';
import { invalid } from './map/record.js';
import { activeStages } from './pipeline.js';
import { queryFirst } from './query.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Deal, DealUpdate>({
  objectType: 'deal',
  sobject: 'Opportunity',
  read: dealOf,
  sent: dealSent,
  columns: dealColumns,
});

/** The deal to create, in the first open stage when it names none: Salesforce needs a stage. */
async function staged(ctx: CallContext, input: DealCreate): Promise<Outcome<DealCreate>> {
  if (input.stageId !== undefined) return { ok: true, value: input };
  const stages = await activeStages(ctx, 'deal.create');
  if (!stages.ok) return stages;
  const first = RemoteId.safeParse(firstOpenStage(stages.value));
  if (!first.success) return invalid('stageId', 'There is no open stage to put the deal in. Give a stageId.');
  return { ok: true, value: { ...input, stageId: first.data } };
}

async function create(ctx: CallContext, input: DealCreate): Promise<Outcome<Deal>> {
  const given = await staged(ctx, input);
  return given.ok ? handlers.create(ctx, given.value) : given;
}

const Products = z.looseObject({ HasOpportunityLineItem: z.boolean() });

/** Whether the amount of a deal can be written: not when the deal has products, whose prices make the amount. */
async function amountWritable(ctx: CallContext, id: RemoteId): Promise<Outcome<void>> {
  if (salesforceId.exec(id) === null) return fail('not_found', messages[404]);
  const soql = `SELECT Id, HasOpportunityLineItem FROM Opportunity WHERE Id = '${id}'`;
  const got = await queryFirst(ctx, { operation: 'deal.update', soql }, Products);
  if (!got.ok) return got;
  if (got.value === undefined) return fail('not_found', messages[404]);
  if (got.value.HasOpportunityLineItem)
    return invalid('amount', 'The amount of this deal is the total of its products. Change the products instead.');
  return { ok: true, value: undefined };
}

const update: NonNullable<ObjectHandler<Deal, DealCreate, DealUpdate>['update']> = async (ctx, id, edit) => {
  const clear = edit.options.clear ?? [];
  if (edit.changes.amount !== undefined || clear.includes('amount')) {
    const writable = await amountWritable(ctx, id);
    if (!writable.ok) return writable;
  }
  return handlers.update(ctx, id, { changes: edit.changes, clear });
};

export const deals: ObjectHandler<Deal, DealCreate, DealUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create,
  update,
  delete: (ctx, id) => handlers.remove(ctx, id),
};

const required = { ...readWrite, requiredOnCreate: true, clearable: false };
const kept = { ...readWrite, clearable: false };

export const dealFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: required,
    amount: readWrite,
    probability: readWrite,
    closeDate: required,
    lostReason: unreadable,
    companyId: readWrite,
    ownerId: kept,
    source: readWrite,
    pipelineId: kept,
    stageId: kept,
    outcome: readOnly,
    closedAt: unreadable,
    contactIds: readOnly,
    status: unreadable,
  },
};
