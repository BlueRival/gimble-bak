// The shapes of deal stages, layouts and pipelines, from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-pipelines.html
// https://www.zoho.com/crm/developer/docs/api/v8/layouts-meta.html
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/fields/pick_list_value.ts (forecast_type
// and probability of a value of the Stage field)
import { z } from 'zod';

const stage = {
  actual_value: z.string().min(1),
  display_value: z.string().min(1),
  /** `Open`, `Closed Won` or `Closed Lost`. */
  forecast_type: z.string().nullish(),
};
const StageChoice = z.looseObject({ ...stage, type: z.string().nullish(), probability: z.number().nullish() });
export type StageChoice = z.infer<typeof StageChoice>;
export const StageFields = z.looseObject({
  fields: z.array(z.looseObject({ api_name: z.string(), pick_list_values: z.array(StageChoice).nullish() })),
});

export const Layouts = z.looseObject({
  layouts: z.array(z.looseObject({ id: z.string().min(1), status: z.string().nullish() })),
});

const ZohoPipeline = z.looseObject({
  actual_value: z.string().min(1),
  display_value: z.string().min(1),
  default: z.boolean().nullish(),
  maps: z.array(z.looseObject({ ...stage, sequence_number: z.number() })),
});
export type ZohoPipeline = z.infer<typeof ZohoPipeline>;
export const Pipelines = z.looseObject({ pipeline: z.array(ZohoPipeline) });
