// What an account supports, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /pipelines: is_deal_probability_enabled)
// Pipedrive refuses a probability with ERR_DEAL_PROBABILITY_NOT_ENABLED_ON_PIPELINE (seen on 2026-12-23).
import type { CallContext, ObjectFeatures, Outcome } from '@gimble/server/connector';
import { readOnly } from './features.js';
import { readAll } from './pipeline.js';
import { PipelineList } from './vendor/pipeline.js';

/** The features of a connection: a deal's probability can be written only when a pipeline has it turned on. */
export async function narrow(ctx: CallContext, features: ObjectFeatures): Promise<Outcome<ObjectFeatures>> {
  const { deal } = features;
  const every = await readAll(ctx, 'pipelines', PipelineList);
  if (!every.ok) return every;
  const enabled = every.value.some((pipeline) => pipeline.is_deal_probability_enabled === true);
  if (enabled || deal === undefined) return { ok: true, value: features };
  return { ok: true, value: { ...features, deal: { ...deal, fields: { ...deal.fields, probability: readOnly } } } };
}
