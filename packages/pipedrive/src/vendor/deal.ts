// The shape of a Pipedrive deal, from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /deals and /deals/{id}, GET
// /deals/search)
import { z } from 'zod';
import { FieldValues, NextCursor } from './value.js';

const id = z.number().int().nullish();
const text = z.string().nullish();

export const VendorDeal = z.looseObject({
  id: z.number().int(),
  title: text,
  owner_id: id,
  person_id: id,
  org_id: id,
  pipeline_id: z.number().int(),
  stage_id: z.number().int(),
  value: z.number().nullish(),
  currency: text,
  /** RFC 3339, such as `2021-01-01T00:00:00Z`. */
  add_time: text,
  update_time: text,
  close_time: text,
  /** The day the deal closed, in the account's time zone, such as `2021-01-01`. */
  local_close_date: text,
  expected_close_date: text,
  status: z.enum(['open', 'won', 'lost', 'deleted']).nullish(),
  is_archived: z.boolean().nullish(),
  probability: z.number().nullish(),
  lost_reason: text,
  origin: text,
  custom_fields: FieldValues.nullish(),
  is_deleted: z.boolean().nullish(),
});
export type VendorDeal = z.infer<typeof VendorDeal>;

const Found = z.looseObject({ item: z.looseObject({ id: z.number().int(), title: text }) });
export const DealSearch = z.looseObject({
  data: z.looseObject({ items: z.array(Found) }).nullable(),
  additional_data: NextCursor,
});
