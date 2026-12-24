// Pipelines and their stages can only be read. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-pipelines.html (GET /settings/pipeline?layout_id=: the pipelines
// of one layout, or an empty answer when it has none)
// https://www.zoho.com/crm/developer/docs/api/v8/layouts-meta.html (GET /settings/layouts?module=Deals: every layout)
// https://www.zoho.com/crm/developer/docs/api/v8/field-meta.html (GET /settings/fields?module=Deals: the Stage field)
import type { ListQuery, Page, Pipeline, RemoteId } from '@gimble/server';
import { type CallContext, fail, type FeatureOf, type ObjectHandler, type Outcome } from '@gimble/server/connector';
import { messages } from './classify.js';
import { readMaybe } from './coql.js';
import { readOnly } from './features.js';
import { onlyPipeline, pipelinesOf, type Placed, singlePipeline, stagesIn } from './map/pipeline.js';
import { invalid } from './map/record.js';
import { request } from './records.js';
import { Layouts, Pipelines, type StageChoice, StageFields } from './vendor/pipeline.js';

const query = { module: 'Deals' } as const;

/** Every stage a deal of the account can be in, whatever its pipeline. */
export async function dealStages(ctx: CallContext, operation: string): Promise<Outcome<readonly StageChoice[]>> {
  const got = await readMaybe(ctx, { ...request(ctx, operation, 'settings/fields'), query }, StageFields);
  if (!got.ok) return got;
  const field = got.value?.fields.find(({ api_name: name }) => name === 'Stage');
  return { ok: true, value: stagesIn(field?.pick_list_values ?? []) };
}

/** The pipelines of every layout of deals. */
async function placedPipelines(ctx: CallContext, operation: string): Promise<Outcome<readonly Placed[]>> {
  const layouts = await readMaybe(ctx, { ...request(ctx, operation, 'settings/layouts'), query }, Layouts);
  if (!layouts.ok) return layouts;
  const placed: Placed[] = [];
  for (const { id, status } of layouts.value?.layouts ?? []) {
    const sent = { ...request(ctx, operation, 'settings/pipeline'), query: { layout_id: id } };
    const got = await readMaybe(ctx, sent, Pipelines);
    if (!got.ok) return got;
    const active = status !== 'inactive';
    placed.push(...(got.value?.pipeline ?? []).map((pipeline) => ({ pipeline, active })));
  }
  return { ok: true, value: placed };
}

/** Every pipeline of the account, those of layouts not in use included. */
async function everyPipeline(ctx: CallContext, operation: string): Promise<Outcome<readonly Pipeline[]>> {
  const stages = await dealStages(ctx, operation);
  if (!stages.ok) return stages;
  const placed = await placedPipelines(ctx, operation);
  if (!placed.ok) return placed;
  const { value } = placed;
  return { ok: true, value: value.length === 0 ? [singlePipeline(stages.value)] : pipelinesOf(value, stages.value) };
}

interface Place {
  readonly pipelineId?: RemoteId;
  readonly stageId?: RemoteId;
}

/** Where a new deal goes: the default pipeline and its first open stage, unless the write names others. */
export async function placeOf(
  ctx: CallContext,
  operation: string,
  { pipelineId, stageId }: Place,
): Promise<Outcome<Required<Place>>> {
  if (pipelineId !== undefined && stageId !== undefined) return { ok: true, value: { pipelineId, stageId } };
  const every = await everyPipeline(ctx, operation);
  if (!every.ok) return every;
  const pipeline = every.value.find(({ id, isDefault }) => (pipelineId === undefined ? isDefault : id === pipelineId));
  if (pipeline === undefined)
    return invalid('pipelineId', 'Name the pipeline of the deal. This account has no default.');
  const stage = stageId ?? pipeline.stages.find(({ outcome }) => outcome === 'open')?.id;
  if (stage === undefined) return invalid('stageId', 'Name the stage of the deal. Its pipeline has no open stage.');
  return { ok: true, value: { pipelineId: pipeline.id, stageId: stage } };
}

/** The pipeline field to send, which an account without pipelines does not have. */
export const pipelineSent = (pipelineId: string | undefined) =>
  pipelineId === undefined || pipelineId === onlyPipeline ? {} : { Pipeline: pipelineId };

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
  return found === undefined ? fail('not_found', messages.missing) : { ok: true, value: found };
}

export const pipelines: ObjectHandler<Pipeline, never, never> = { list, get };

export const pipelineFeatures: FeatureOf<'pipeline'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  fields: { name: readOnly, stages: readOnly, isDefault: readOnly, status: readOnly },
};
