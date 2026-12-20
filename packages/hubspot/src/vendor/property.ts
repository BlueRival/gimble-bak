// The shape of one HubSpot property definition, from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/get-properties
import { z } from 'zod';

const Option = z.looseObject({
  label: z.string(),
  value: z.string(),
  hidden: z.boolean(),
  displayOrder: z.number().int().optional(),
});

export const Property = z.looseObject({
  name: z.string().min(1),
  label: z.string(),
  type: z.string(),
  fieldType: z.string(),
  description: z.string(),
  options: z.array(Option),
  hidden: z.boolean().optional(),
  hubspotDefined: z.boolean().optional(),
  calculated: z.boolean().optional(),
  externalOptions: z.boolean().optional(),
  referencedObjectType: z.string().optional(),
  numberDisplayHint: z.string().optional(),
  textDisplayHint: z.string().optional(),
  showCurrencySymbol: z.boolean().optional(),
  modificationMetadata: z.looseObject({ readOnlyValue: z.boolean() }).optional(),
});
export type Property = z.infer<typeof Property>;

export const Properties = z.looseObject({ results: z.array(Property) });
