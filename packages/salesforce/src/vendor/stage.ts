// The shape of one opportunity stage, from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_opportunitystage.htm
// (ApiName identifies the picklist value; MasterLabel and DefaultProbability can be empty; IsClosed, IsWon and
// IsActive are booleans; SortOrder orders the picklist)
import { z } from 'zod';

/** One value of the opportunity stage picklist. */
export const OpportunityStage = z.looseObject({
  ApiName: z.string().min(1),
  MasterLabel: z.string().nullish(),
  IsClosed: z.boolean(),
  IsWon: z.boolean(),
  DefaultProbability: z.number().nullish(),
});
export type OpportunityStage = z.infer<typeof OpportunityStage>;
