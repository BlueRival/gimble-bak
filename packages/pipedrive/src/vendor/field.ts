// The shape of a Pipedrive field, from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizationFields, GET /personFields)
import { z } from 'zod';
import { NextCursor } from './value.js';

/** The id is a number, a word (the types of an activity), or true and false (whether an activity is done). */
const Option = z.looseObject({ id: z.union([z.number().int(), z.string(), z.boolean()]), label: z.string() });

export const VendorField = z.looseObject({
  field_name: z.string(),
  /** The key of the value: a name for a standard field, a 40-character hash for a custom field. */
  field_code: z.string(),
  field_type: z.string(),
  options: z.array(Option).nullish(),
  is_custom_field: z.boolean(),
});
export type VendorField = z.infer<typeof VendorField>;

export const FieldPage = z.looseObject({ data: z.array(VendorField).nullable(), additional_data: NextCursor });
