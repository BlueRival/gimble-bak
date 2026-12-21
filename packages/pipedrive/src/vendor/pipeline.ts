// The shapes of Pipedrive pipelines and stages, from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /pipelines, GET /stages)
import { z } from 'zod';
import { NextCursor } from './value.js';

export const VendorPipeline = z.looseObject({
  id: z.number().int(),
  name: z.string().nullish(),
  /** The lowest is the default pipeline. */
  order_nr: z.number().int(),
  is_deleted: z.boolean().nullish(),
  is_deal_probability_enabled: z.boolean().nullish(),
});
export type VendorPipeline = z.infer<typeof VendorPipeline>;

export const VendorStage = z.looseObject({
  id: z.number().int(),
  name: z.string().nullish(),
  order_nr: z.number().int(),
  pipeline_id: z.number().int(),
  is_deleted: z.boolean().nullish(),
  /** A percentage. */
  deal_probability: z.number().nullish(),
});
export type VendorStage = z.infer<typeof VendorStage>;

export const PipelineList = z.looseObject({ data: z.array(VendorPipeline).nullable(), additional_data: NextCursor });
export const StageList = z.looseObject({ data: z.array(VendorStage).nullable(), additional_data: NextCursor });
