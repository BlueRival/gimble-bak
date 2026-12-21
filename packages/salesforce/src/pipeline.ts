// The one pipeline of a Salesforce org. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_opportunitystage.htm (OpportunityStage supports query; IsActive says whether a stage can
// be used; SortOrder orders the stages)
import type { ObjectCapabilities, Pipeline, RemoteId } from 'gimble';
import { type CallContext, fail, type ObjectHandler, type Outcome } from 'gimble/connector';
import { messages } from './classify.js';
import { readOnly } from './features.js';
import { pipelineId, pipelineOf } from './map/pipeline.js';
import { queryEvery } from './query.js';
import { OpportunityStage } from './vendor/stage.js';

const soql =
  'SELECT Id, ApiName, MasterLabel, IsClosed, IsWon, DefaultProbability, SortOrder FROM OpportunityStage' +
  ' WHERE IsActive = true ORDER BY SortOrder';

/** Every active stage in its order, in one call. */
export const activeStages = (ctx: CallContext, operation: string): Promise<Outcome<readonly OpportunityStage[]>> =>
  queryEvery(ctx, { operation, soql, what: 'stages' }, OpportunityStage);

async function thePipeline(ctx: CallContext, operation: string): Promise<Outcome<Pipeline>> {
  const stages = await activeStages(ctx, operation);
  return stages.ok ? { ok: true, value: pipelineOf(stages.value) } : stages;
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<Pipeline>> {
  if (id !== pipelineId) return fail('not_found', messages[404]);
  return thePipeline(ctx, 'pipeline.get');
}

export const pipelines: ObjectHandler<Pipeline, never, never> = {
  list: async (ctx) => {
    const one = await thePipeline(ctx, 'pipeline.list');
    return one.ok ? { ok: true, value: { items: [one.value] } } : one;
  },
  get,
};

export const pipelineFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  fields: { name: readOnly, stages: readOnly, isDefault: readOnly, status: readOnly },
};
