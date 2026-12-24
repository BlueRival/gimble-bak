// The shape of the pipelines of one object, from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/pipelines/get-pipelines
import { z } from 'zod';

const VendorStage = z.looseObject({
  id: z.string().min(1),
  label: z.string(),
  displayOrder: z.number().int(),
  /** For deals, `probability` from 0.0 to 1.0. The guide's samples also show `isClosed`, `true` or `false`. */
  metadata: z.record(z.string(), z.string()),
  archived: z.boolean(),
});
export type VendorStage = z.infer<typeof VendorStage>;

const VendorPipeline = z.looseObject({
  id: z.string().min(1),
  label: z.string(),
  displayOrder: z.number().int(),
  stages: z.array(VendorStage),
  archived: z.boolean(),
});
export type VendorPipeline = z.infer<typeof VendorPipeline>;

/** Every pipeline of the object. The answer has no paging. */
export const PipelineList = z.looseObject({ results: z.array(VendorPipeline) });
