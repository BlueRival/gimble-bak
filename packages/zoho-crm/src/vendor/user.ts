// The shape of a Zoho CRM user, from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-users.html
import { z } from 'zod';

export const ZohoUser = z.looseObject({
  id: z.string().min(1),
  full_name: z.string().nullish(),
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  email: z.string().nullish(),
  /** `active` for a user who can sign in. */
  status: z.string().nullish(),
  time_zone: z.string().nullish(),
  created_time: z.string().nullish(),
  Modified_Time: z.string().nullish(),
});
export type ZohoUser = z.infer<typeof ZohoUser>;
export const Users = z.looseObject({
  users: z.array(ZohoUser),
  info: z.looseObject({ more_records: z.boolean().nullish() }).nullish(),
});
