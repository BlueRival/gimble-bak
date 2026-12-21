// The shape of an object's describe, from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_describe.htm (GET
// sobjects/{object}/describe: name and fields)
// https://developer.salesforce.com/docs/atlas.en-us.api.meta/api/ (the SOAP API Developer Guide), page
// sforce_api_calls_describesobjects_describesobjectresult.htm (Field, FieldType and PicklistEntry)
import { z } from 'zod';

const PicklistEntry = z.looseObject({ value: z.string(), label: z.string().nullish(), active: z.boolean() });

export const DescribedField = z.looseObject({
  /** The API name: the key of the value in a record. Custom names end in `__c`. */
  name: z.string().min(1).max(256),
  label: z.string(),
  type: z.string(),
  custom: z.boolean(),
  nillable: z.boolean(),
  createable: z.boolean(),
  updateable: z.boolean(),
  defaultedOnCreate: z.boolean(),
  /** The most characters a value may have, or 255 when it may have 255 or more. */
  length: z.number().int().nullish(),
  /** The digits after the decimal point of a number. */
  scale: z.number().int().nullish(),
  referenceTo: z.array(z.string()).nullish(),
  picklistValues: z.array(PicklistEntry).nullish(),
  inlineHelpText: z.string().nullish(),
});
export type DescribedField = z.infer<typeof DescribedField>;

export const Describe = z.looseObject({ name: z.string(), fields: z.array(DescribedField) });
