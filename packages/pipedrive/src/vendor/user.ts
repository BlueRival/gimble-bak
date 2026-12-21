// The shape of a Pipedrive user, from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users, GET /users/{id})
import { z } from 'zod';

export const PipedriveUser = z.looseObject({
  id: z.number().int(),
  name: z.string().nullish(),
  email: z.string().nullish(),
  /** "YYYY-MM-DD HH:MM:SS" in UTC. */
  created: z.string().nullish(),
  modified: z.string().nullish(),
  active_flag: z.boolean(),
  timezone_name: z.string().nullish(),
});
export type PipedriveUser = z.infer<typeof PipedriveUser>;

export const UserList = z.looseObject({ data: z.array(PipedriveUser).nullable() });
export const OneUser = z.looseObject({ data: PipedriveUser });
