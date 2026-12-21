// The shape of a Pipedrive lead, from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET, POST /leads; GET /leads/archived; GET, PATCH, DELETE
// /leads/{id}: id "The unique ID of the lead in the UUID format", deal_id "The ID of the deal if the lead was converted
// into a deal", add_time and update_time "in ISO format"; custom fields come at the top, "in the same format as with
// the Deals endpoints")
import { z } from 'zod';
import { NextCursor, OffsetPages } from './value.js';

const id = z.number().int().nullish();

export const VendorLead = z.looseObject({
  id: z.string(),
  title: z.string().nullish(),
  owner_id: id,
  person_id: id,
  organization_id: id,
  deal_id: id,
  is_archived: z.boolean().nullish(),
  /** ISO 8601, such as `2020-10-14T11:30:36.551Z`. */
  add_time: z.string().nullish(),
  update_time: z.string().nullish(),
});
export type VendorLead = z.infer<typeof VendorLead>;

export const LeadPage = z.looseObject({ data: z.array(VendorLead).nullable(), additional_data: OffsetPages });
export const OneLead = z.looseObject({ data: VendorLead });

// The conversion of a lead, from https://developers.pipedrive.com/docs/api/v2/openapi.yaml (POST
// /leads/{id}/convert/deal: data.conversion_id, a UUID; GET /leads/{id}/convert/status/{conversion_id}: status
// not_started, running, completed, failed or rejected; "After successful conversion the converted entity ID is also
// present", as deal_id)
const conversionId = z.uuid();

export const ConversionStarted = z.looseObject({ data: z.looseObject({ conversion_id: conversionId }) });
export const ConversionStatus = z.looseObject({
  data: z.looseObject({
    conversion_id: conversionId,
    status: z.enum(['not_started', 'running', 'completed', 'failed', 'rejected']),
    deal_id: id,
  }),
});

// A page of a lead search, from https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /leads/search:
// data.items[].item with the lead's id and title, and additional_data.next_cursor)
const FoundLead = z.looseObject({ item: z.looseObject({ id: z.string(), title: z.string().nullish() }) });
export const LeadSearch = z.looseObject({
  data: z.looseObject({ items: z.array(FoundLead) }).nullable(),
  additional_data: NextCursor,
});
