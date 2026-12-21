// The shape of a Pipedrive activity, from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /activities and /activities/{id};
// attendees only with include_fields=attendees)
import { z } from 'zod';
import { FieldValues, PostalAddress } from './value.js';

const id = z.number().int().nullish();
const text = z.string().nullish();

const Participant = z.looseObject({ person_id: z.number().int(), primary: z.boolean().nullish() });

const Attendee = z.looseObject({ email: text, name: text, status: text, person_id: id, user_id: id });
export type VendorAttendee = z.infer<typeof Attendee>;

export const VendorActivity = z.looseObject({
  id: z.number().int(),
  subject: text,
  /** The key of the activity type, such as `call` or `meeting`. */
  type: text,
  owner_id: id,
  is_deleted: z.boolean().nullish(),
  /** RFC 3339, such as `2021-01-01T00:00:00Z`. Always present: a call or meeting with no due date falls back to it. */
  add_time: z.iso.datetime({ offset: true }),
  update_time: text,
  deal_id: id,
  /** A lead id is a UUID. */
  lead_id: text,
  person_id: id,
  org_id: id,
  /** Such as `2021-01-01`. */
  due_date: text,
  /** In UTC, such as `15:00:00` or `15:00`. */
  due_time: text,
  /** Such as `01:00:00`. */
  duration: text,
  done: z.boolean().nullish(),
  marked_as_done_time: text,
  location: PostalAddress.nullish(),
  participants: z.array(Participant).nullish(),
  attendees: z.array(Attendee).nullish(),
  note: text,
  custom_fields: FieldValues.nullish(),
});
export type VendorActivity = z.infer<typeof VendorActivity>;
