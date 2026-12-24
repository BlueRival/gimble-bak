// The one pipeline of a Salesforce org, made of its opportunity stages. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_opportunitystage.htm
// (each stage is a value of the StageName picklist of an opportunity, identified by its ApiName; IsClosed and IsWon
// say how a deal in it ends; DefaultProbability is its probability)
// Salesforce sets the stages of a sales process per record type; reading sales processes is not settled, so every
// active stage is in one pipeline.
import { Decimal, Pipeline, RemoteId } from '@gimble/server';
import type { OpportunityStage } from '../vendor/stage.js';
import { entry } from './record.js';

/** The id of the one pipeline. */
export const pipelineId = RemoteId.parse('default');

const outcomeOf = ({ IsClosed, IsWon }: OpportunityStage) => {
  if (!IsClosed) return 'open';
  return IsWon ? 'won' : 'lost';
};

/** The one pipeline, from the stages in their order. A stage's id is its API name, which a deal holds. */
export function pipelineOf(stages: readonly OpportunityStage[]): Pipeline {
  return Pipeline.parse({
    id: pipelineId,
    name: 'Opportunity stages',
    isDefault: true,
    status: 'active',
    stages: stages.map((stage, order) => {
      const probability = Decimal.safeParse(String(stage.DefaultProbability));
      return {
        id: stage.ApiName,
        name: stage.MasterLabel ?? stage.ApiName,
        order,
        outcome: outcomeOf(stage),
        ...entry('probability', probability.success ? probability.data : undefined),
        status: 'active',
      };
    }),
  });
}

/** The first stage a deal can be open in, which a deal starts in when no stage is given. */
export const firstOpenStage = (stages: readonly OpportunityStage[]): string | undefined =>
  stages.find(({ IsClosed }) => !IsClosed)?.ApiName;
