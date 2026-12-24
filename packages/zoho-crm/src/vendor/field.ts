// The shape of a field of a module, from:
// https://www.zoho.com/crm/developer/docs/api/v8/field-meta.html
import { z } from 'zod';

const Choice = z.looseObject({
  display_value: z.string(),
  actual_value: z.string(),
  /** `used` for an option that can be chosen. */
  type: z.string().nullish(),
});

export const Field = z.looseObject({
  api_name: z.string().min(1),
  field_label: z.string(),
  data_type: z.string(),
  custom_field: z.boolean().nullish(),
  system_mandatory: z.boolean().nullish(),
  /** True when the field can never be edited. */
  field_read_only: z.boolean().nullish(),
  read_only: z.boolean().nullish(),
  operation_type: z.looseObject({ api_create: z.boolean().nullish(), api_update: z.boolean().nullish() }).nullish(),
  length: z.number().int().nullish(),
  decimal_place: z.number().int().nullish(),
  pick_list_values: z.array(Choice).nullish(),
  lookup: z.looseObject({ module: z.looseObject({ api_name: z.string().nullish() }).nullish() }).nullish(),
});
export type Field = z.infer<typeof Field>;
export const Fields = z.looseObject({ fields: z.array(Field) });
