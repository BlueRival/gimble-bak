import type { Pipeline } from '../model/deals.js';
import type { Issue } from '../model/errors.js';

/** Where a deal is to be put. */
export interface Place {
  readonly pipelineId?: string;
  readonly stageId?: string;
}

/** The pipelines that the stage can be in. Without a pipeline, a new deal goes to the default one. */
function candidates(pipelines: readonly Pipeline[], place: Place, by: 'create' | 'update'): readonly Pipeline[] {
  if (place.pipelineId !== undefined) return pipelines.filter(({ id }) => id === place.pipelineId);
  const standard = by === 'create' ? pipelines.filter(({ isDefault }) => isDefault) : [];
  return standard.length > 0 ? standard : pipelines;
}

/** What is wrong with the place a write gives a deal. */
export function stageIssues(pipelines: readonly Pipeline[], place: Place, by: 'create' | 'update'): readonly Issue[] {
  const open = candidates(pipelines, place, by);
  if (place.pipelineId !== undefined && open.length === 0) {
    return [{ path: 'pipelineId', message: 'There is no pipeline with this id.' }];
  }
  const hasStage = open.some(({ stages }) => stages.some(({ id }) => id === place.stageId));
  if (place.stageId === undefined || hasStage) return [];
  return [{ path: 'stageId', message: 'The pipeline of the deal has no stage with this id.' }];
}
