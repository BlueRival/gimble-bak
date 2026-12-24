// Pipedrive pipelines and stages to unified pipelines, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /pipelines: order_nr, "The pipeline with the lowest
// `order_nr` is considered the default", is_deleted, is_deal_probability_enabled; GET /stages: order_nr,
// deal_probability, pipeline_id, is_deleted; GET /deals: status "open", "won", "lost")
import { Pipeline } from '@gimble/server';
import type { VendorPipeline, VendorStage } from '../vendor/pipeline.js';
import { decimalOf, entry, filled } from './record.js';
import type { ClosedOutcome } from './stage.js';

const statusOf = (deleted: boolean | null | undefined) => (deleted === true ? 'archived' : 'active');
const names: Readonly<Record<ClosedOutcome, string>> = { won: 'Won', lost: 'Lost' };

/** The stage a won or lost deal of the pipeline is in: Pipedrive keeps these as a deal status. */
function closedStage(pipeline: VendorPipeline, outcome: ClosedOutcome, order: number) {
  const status = statusOf(pipeline.is_deleted);
  return { id: `${outcome}:${String(pipeline.id)}`, name: names[outcome], order, outcome, status };
}

/** The stages of one pipeline in order from 0, then its won and lost stages. */
function stagesOf(pipeline: VendorPipeline, stages: readonly VendorStage[]) {
  const own = stages.filter((stage) => stage.pipeline_id === pipeline.id).sort((a, b) => a.order_nr - b.order_nr);
  const probable = pipeline.is_deal_probability_enabled === true;
  const open = own.map((stage, order) => {
    const probability = probable ? decimalOf(stage.deal_probability) : undefined;
    const status = pipeline.is_deleted === true ? 'archived' : statusOf(stage.is_deleted);
    const name = filled(stage.name) ?? String(stage.id);
    const id = String(stage.id);
    return { id, name, order, outcome: 'open' as const, ...entry('probability', probability), status };
  });
  return [...open, closedStage(pipeline, 'won', open.length), closedStage(pipeline, 'lost', open.length + 1)];
}

/** The id of the default pipeline: the live one with the lowest order. */
function defaultOf(pipelines: readonly VendorPipeline[]): number | undefined {
  const live = pipelines.filter((pipeline) => pipeline.is_deleted !== true);
  return live.reduce<VendorPipeline | undefined>(
    (low, each) => (low && low.order_nr <= each.order_nr ? low : each),
    undefined,
  )?.id;
}

/** Every pipeline of the account, with its stages, in the order Pipedrive lists them. */
export function pipelinesOf(pipelines: readonly VendorPipeline[], stages: readonly VendorStage[]): readonly Pipeline[] {
  const fallback = defaultOf(pipelines);
  return pipelines.map((pipeline) =>
    Pipeline.parse({
      id: String(pipeline.id),
      name: filled(pipeline.name) ?? String(pipeline.id),
      stages: stagesOf(pipeline, stages),
      isDefault: pipeline.id === fallback,
      status: statusOf(pipeline.is_deleted),
    }),
  );
}
