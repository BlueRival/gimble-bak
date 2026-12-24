// Pipelines and their stages can only be read. Written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/pipelines/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/pipelines/get-pipelines ("without paging")
import type { ListQuery, Page, Pipeline, RemoteId } from '@gimble/server';
import { type CallContext, fail, type FeatureOf, type ObjectHandler, type Outcome } from '@gimble/server/connector';
import { pipelinesUrl } from './api.js';
import { classify, messages } from './classify.js';
import { readOnly } from './features.js';
import { pipelinesOf } from './map/pipeline.js';
import { invalid } from './map/record.js';
import { PipelineList } from './vendor/pipeline.js';

/** Every deal pipeline of the account, in order. */
export async function everyPipeline(ctx: CallContext, operation: string): Promise<Outcome<readonly Pipeline[]>> {
  const sent = { method: 'GET', url: pipelinesUrl('0-3'), operation, retrySafe: true, auth: 'grant' } as const;
  const got = await ctx.http.json(sent, PipelineList, classify);
  return got.ok ? { ok: true, value: pipelinesOf(got.value.value.results) } : got;
}

export interface Place {
  readonly pipelineId?: RemoteId;
  readonly stageId?: RemoteId;
}

/** The pipeline a place names, the one its stage is in, or the default one. */
function pipelineIn(every: readonly Pipeline[], { pipelineId, stageId }: Place): Pipeline | undefined {
  if (pipelineId !== undefined) return every.find(({ id }) => id === pipelineId);
  if (stageId === undefined) return every.find(({ isDefault }) => isDefault);
  return every.find(({ stages }) => stages.some(({ id }) => id === stageId));
}

/** Where a deal goes: the first open stage of the pipeline, unless the write names the stage. */
export function placeOf(every: readonly Pipeline[], place: Place): Outcome<Required<Place>> {
  const pipeline = pipelineIn(every, place);
  if (pipeline === undefined) {
    const path = place.pipelineId === undefined && place.stageId !== undefined ? 'stageId' : 'pipelineId';
    return invalid(path, 'This CRM account has no such pipeline or stage. List the pipelines to see them.');
  }
  const open = pipeline.stages.find(({ outcome, status }) => outcome === 'open' && status === 'active');
  const stageId = place.stageId ?? open?.id;
  if (stageId === undefined) return invalid('stageId', 'Name the stage of the deal. Its pipeline has no open stage.');
  return { ok: true, value: { pipelineId: pipeline.id, stageId } };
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
  return found === undefined ? fail('not_found', messages[404]) : { ok: true, value: found };
}

export const pipelines: ObjectHandler<Pipeline, never, never> = { list, get };

export const pipelineFeatures: FeatureOf<'pipeline'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  fields: { name: readOnly, stages: readOnly, isDefault: readOnly, status: readOnly },
};
