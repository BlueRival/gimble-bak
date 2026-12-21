// The shape of a Pipedrive note, from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET, POST /notes; GET, PUT, DELETE /notes/{id}: content
// "in HTML format", active_flag "Whether the note is active or deleted", additional_data.pagination next_start and
// more_items_in_collection)
import { z } from 'zod';

const id = z.number().int().nullish();

export const VendorNote = z.looseObject({
  id: z.number().int(),
  active_flag: z.boolean().nullish(),
  /** "YYYY-MM-DD HH:MM:SS" in UTC. */
  add_time: z.string().nullish(),
  update_time: z.string().nullish(),
  content: z.string().nullish(),
  deal_id: id,
  /** A lead id is a UUID. */
  lead_id: z.string().nullish(),
  org_id: id,
  person_id: id,
  /** The author. */
  user_id: id,
});
export type VendorNote = z.infer<typeof VendorNote>;

export const NotePagination = z.looseObject({
  more_items_in_collection: z.boolean().nullish(),
  next_start: z.number().int().nullish(),
});

export const NotePage = z.looseObject({
  data: z.array(VendorNote).nullable(),
  additional_data: z.looseObject({ pagination: NotePagination.nullish() }).nullish(),
});
export type NotePagination = z.infer<typeof NotePagination>;
export const OneNote = z.looseObject({ data: VendorNote });
