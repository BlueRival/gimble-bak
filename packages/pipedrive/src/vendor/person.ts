// The shape of a Pipedrive person, from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /persons and /persons/{id},
// GET /persons/search)
import { z } from 'zod';
import { FieldValues, NextCursor, PostalAddress } from './value.js';

/** One email address or phone number. The docs name the labels `work` and `home` and list no others. */
export const ContactPoint = z.looseObject({
  value: z.string().nullish(),
  primary: z.boolean().nullish(),
  label: z.string().nullish(),
});
export type ContactPoint = z.infer<typeof ContactPoint>;

export const Person = z.looseObject({
  id: z.number().int(),
  name: z.string().nullish(),
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  owner_id: z.number().int().nullish(),
  org_id: z.number().int().nullish(),
  /** RFC 3339, such as `2021-01-01T00:00:00Z`. */
  add_time: z.string().nullish(),
  update_time: z.string().nullish(),
  emails: z.array(ContactPoint).nullish(),
  phones: z.array(ContactPoint).nullish(),
  /** The next three come only from accounts with contact sync turned on. */
  birthday: z.string().nullish(),
  job_title: z.string().nullish(),
  postal_address: PostalAddress.nullish(),
  custom_fields: FieldValues.nullish(),
  is_deleted: z.boolean().nullish(),
});
export type Person = z.infer<typeof Person>;

const Found = z.looseObject({
  item: z.looseObject({
    id: z.number().int(),
    name: z.string().nullish(),
    emails: z.array(z.string()).nullish(),
    phones: z.array(z.string()).nullish(),
  }),
});
export type FoundPerson = z.infer<typeof Found>['item'];

export const PersonSearch = z.looseObject({
  data: z.looseObject({ items: z.array(Found) }).nullable(),
  additional_data: NextCursor,
});
