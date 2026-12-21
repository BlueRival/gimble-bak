// The shape of a Salesforce user, from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_user.htm
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (CreatedDate, SystemModstamp)
import { z } from 'zod';

/** The fields every read of a user asks for. */
export const userColumns = [
  'Id',
  'Name',
  'FirstName',
  'LastName',
  'Email',
  'IsActive',
  'TimeZoneSidKey',
  'CreatedDate',
  'SystemModstamp',
] as const;

export const SalesforceUser = z.looseObject({
  Id: z.string().min(1),
  Name: z.string().nullish(),
  FirstName: z.string().nullish(),
  LastName: z.string().nullish(),
  Email: z.string().nullish(),
  IsActive: z.boolean(),
  /** A region and city name, such as "Europe/Berlin". */
  TimeZoneSidKey: z.string().nullish(),
  CreatedDate: z.string().nullish(),
  SystemModstamp: z.string().nullish(),
});
export type SalesforceUser = z.infer<typeof SalesforceUser>;
