// Pipelines and their stages can only be read. Written from:
// https://learn.microsoft.com/en-us/power-automate/developer/business-process-flows-code
// (workflows with category 4, a business process flow, and type 1, its definition; processstages)
import type { ListQuery, Page, Pipeline, RemoteId } from '@gimble/server';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/server/connector';
import { readOnly } from './features.js';
import { pipelinesOf, stagesIn } from './map/pipeline.js';
import { selectAll } from './query.js';
import { notFound } from './records.js';
import { Flow, FlowStage } from './vendor/flow.js';

/** The flows a deal can be in, and the stages in them for deals. */
export interface Flows {
  readonly flows: readonly Flow[];
  readonly stages: readonly FlowStage[];
}

const flowQuery = {
  $select: 'name,uniquename,statecode,processorder,primaryentity',
  $filter: "category eq 4 and type eq 1 and (primaryentity eq 'opportunity' or primaryentity eq 'lead')",
};
const stageQuery = {
  $select: 'stagename,stagecategory,_processid_value',
  $filter: "primaryentitytypecode eq 'opportunity'",
};

export async function readFlows(ctx: CallContext, operation: string): Promise<Outcome<Flows>> {
  const flows = await selectAll(ctx, { operation, set: 'workflows', query: flowQuery }, Flow);
  if (!flows.ok) return flows;
  if (flows.value.length === 0) return { ok: true, value: { flows: [], stages: [] } };
  const stages = await selectAll(ctx, { operation, set: 'processstages', query: stageQuery }, FlowStage);
  if (!stages.ok) return stages;
  // A flow that starts with a lead counts only when it goes on to a deal.
  const used = flows.value.filter((flow) => stagesIn(flow, stages.value).length > 0);
  return { ok: true, value: { flows: used, stages: stages.value } };
}

async function everyPipeline(ctx: CallContext, operation: string): Promise<Outcome<readonly Pipeline[]>> {
  const read = await readFlows(ctx, operation);
  return read.ok ? { ok: true, value: pipelinesOf(read.value.flows, read.value.stages) } : read;
}

async function list(ctx: CallContext, { includeArchived }: ListQuery): Promise<Outcome<Page<Pipeline>>> {
  const every = await everyPipeline(ctx, 'pipeline.list');
  if (!every.ok) return every;
  const items = every.value.filter(({ status }) => includeArchived === true || status === 'active');
  return { ok: true, value: { items } };
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<Pipeline>> {
  const every = await everyPipeline(ctx, 'pipeline.get');
  if (!every.ok) return every;
  const found = every.value.find((pipeline) => pipeline.id === id);
  return found === undefined ? notFound() : { ok: true, value: found };
}

export const pipelines: ObjectHandler<Pipeline, never, never> = { list, get };

export const pipelineFeatures: FeatureOf<'pipeline'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  fields: { name: readOnly, stages: readOnly, isDefault: readOnly, status: readOnly },
};
