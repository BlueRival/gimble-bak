// The shape of a Pipedrive organization, from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /organizations and /organizations/{id},
// GET /organizations/search)
import { z } from 'zod';
import { FieldValues, NextCursor } from './value.js';

const part = z.string().nullish();

export const OrganizationAddress = z.looseObject({
  value: part,
  country: part,
  admin_area_level_1: part,
  admin_area_level_2: part,
  locality: part,
  sublocality: part,
  route: part,
  street_number: part,
  subpremise: part,
  postal_code: part,
});
export type OrganizationAddress = z.infer<typeof OrganizationAddress>;

export const Organization = z.looseObject({
  id: z.number().int(),
  name: z.string().nullish(),
  owner_id: z.number().int().nullish(),
  /** RFC 3339, such as `2021-01-01T00:00:00Z`. */
  add_time: z.string().nullish(),
  update_time: z.string().nullish(),
  address: OrganizationAddress.nullish(),
  website: z.string().nullish(),
  linkedin: z.string().nullish(),
  industry: z.number().int().nullish(),
  employee_count: z.number().int().nullish(),
  custom_fields: FieldValues.nullish(),
});
export type Organization = z.infer<typeof Organization>;

export const OneOrganization = z.looseObject({ data: Organization });
export const OrganizationPage = z.looseObject({ data: z.array(Organization).nullable(), additional_data: NextCursor });

const Found = z.looseObject({ item: z.looseObject({ id: z.number().int(), name: z.string().nullish() }) });
export const OrganizationSearch = z.looseObject({
  data: z.looseObject({ items: z.array(Found) }).nullable(),
  additional_data: NextCursor,
});
