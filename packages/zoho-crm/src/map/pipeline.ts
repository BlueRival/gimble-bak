// Zoho CRM pipelines and stages to unified pipelines, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-pipelines.html (maps: the stages, with sequence_number and
// forecast_type)
// A deal holds its pipeline and its stage by name, so those names are the ids.
import { Decimal, Pipeline, RemoteId, type StageOutcome } from '@gimble/server';
import type { StageChoice, ZohoPipeline } from '../vendor/pipeline.js';
import { entry } from './record.js';

/** The id of the one pipeline of an account that has no pipelines. */
export const onlyPipeline = RemoteId.parse('default');

const outcomes = new Map<string, StageOutcome>([
  ['Closed Won', 'won'],
  ['Closed Lost', 'lost'],
]);
export const outcomeOf = (forecast: string | null | undefined): StageOutcome => outcomes.get(forecast ?? '') ?? 'open';

/** The stages of the account. The choice for no stage is not one. */
export const stagesIn = (choices: readonly StageChoice[]) =>
  choices.filter(({ actual_value: key }) => key !== '-None-');

type AnyStage = Pick<StageChoice, 'actual_value' | 'display_value' | 'forecast_type' | 'type'>;

const stageOf = (stage: AnyStage, order: number, choices: readonly StageChoice[]) => {
  const known = choices.find(({ actual_value: key }) => key === stage.actual_value);
  return {
    id: stage.actual_value,
    name: stage.display_value,
    order,
    outcome: outcomeOf(stage.forecast_type),
    ...entry('probability', Decimal.safeParse(String(known?.probability)).data),
    status: stage.type === 'unused' ? 'archived' : 'active',
  };
};

/** One pipeline of a layout and whether the layout is in use. */
export interface Placed {
  readonly pipeline: ZohoPipeline;
  readonly active: boolean;
}

/** Every pipeline once, the first default one of a layout in use being the default. */
export function pipelinesOf(placed: readonly Placed[], choices: readonly StageChoice[]): readonly Pipeline[] {
  const standard = placed.find(({ pipeline, active }) => active && pipeline.default === true);
  const byId = new Map<string, Pipeline>();
  for (const each of placed) {
    const { pipeline, active } = each;
    const stages = pipeline.maps.toSorted((a, b) => a.sequence_number - b.sequence_number);
    const made = Pipeline.parse({
      id: pipeline.actual_value,
      name: pipeline.display_value,
      stages: stages.map((stage, order) => stageOf(stage, order, choices)),
      isDefault: each === standard,
      status: active ? 'active' : 'archived',
    });
    const before = byId.get(made.id);
    if (before === undefined || (before.status === 'archived' && active)) byId.set(made.id, made);
  }
  return [...byId.values()];
}

/** The one pipeline of an account without pipelines: every stage in its order. */
export const singlePipeline = (choices: readonly StageChoice[]): Pipeline =>
  Pipeline.parse({
    id: onlyPipeline,
    name: 'Deal stages',
    stages: choices.map((stage, order) => stageOf(stage, order, choices)),
    isDefault: true,
    status: 'active',
  });
