// The body of a version 2 webhook, from:
// https://pipedrive.readme.io/docs/guide-for-webhooks-v2 (meta, data, previous: data is null on a delete and previous
// holds the last state; on a change previous holds the fields that changed; merged_to_id "only present for delete
// events that were done as part of a merge action")
// https://pipedrive.readme.io/docs/webhooks-v2-migration-guide (samples: ids in meta are text)
import { z } from 'zod';

const id = z.union([z.string().min(1), z.number().int()]).transform(String);

const State = z.looseObject({
  /** The type of an activity. */
  type: z.string().nullish(),
  /** The pipeline of a stage. */
  pipeline_id: id.nullish(),
});

export const VendorEvent = z.looseObject({
  meta: z.looseObject({
    action: z.enum(['create', 'change', 'delete']),
    entity: z.string(),
    entity_id: id,
    company_id: id,
    timestamp: z.string().nullish(),
    merged_to_id: id.nullish(),
  }),
  data: State.nullish(),
  previous: State.nullish(),
});
export type VendorEvent = z.infer<typeof VendorEvent>;

export const CreatedWebhook = z.looseObject({ data: z.looseObject({ id }) });
