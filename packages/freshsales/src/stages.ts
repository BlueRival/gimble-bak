// The deal pipelines of an account and the stages of each, written from this section of
// https://developers.freshworks.com/crm/api/:
// #admin_configuration (selector/deal_pipelines; selector/deal_stages gives those of the default pipeline, each with
// deal_pipeline_id; selector/deal_pipelines/{id}/deal_stages gives those of one pipeline)
import type { FieldsContext, Outcome } from '@gimble/server/connector';
import { answerOf, request } from './request.js';
import { type VendorPipeline, VendorPipelines, type VendorStage, VendorStages } from './vendor/config.js';

/** A pipeline with its stages in order. */
export interface Staged {
  readonly pipeline: VendorPipeline;
  readonly stages: readonly VendorStage[];
  readonly isDefault: boolean;
}

export async function readStages(ctx: FieldsContext, operation: string): Promise<Outcome<readonly Staged[]>> {
  const read = (path: string) => answerOf(ctx, request(ctx, operation, path), VendorStages);
  const listed = await answerOf(ctx, request(ctx, operation, 'selector/deal_pipelines'), VendorPipelines);
  if (!listed.ok) return listed;
  const first = await read('selector/deal_stages');
  if (!first.ok) return first;
  const defaultId = first.value.deal_stages[0]?.deal_pipeline_id;
  const staged: Staged[] = [];
  for (const pipeline of listed.value.deal_pipelines) {
    const isDefault = pipeline.id === defaultId;
    const got = isDefault ? first : await read(`selector/deal_pipelines/${pipeline.id}/deal_stages`);
    if (!got.ok) return got;
    staged.push({ pipeline, stages: got.value.deal_stages, isDefault });
  }
  return { ok: true, value: staged };
}
