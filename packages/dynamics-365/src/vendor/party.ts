// The people on an activity, from:
// activityparty-entity (participationtypemask: 1 sender, 2 to, 3 cc, 5 required attendee, 6 optional attendee)
// webapi/reference/activityparty (addressused; partyid_contact, partyid_lead, partyid_systemuser)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { z } from 'zod';

const Party = z
  .object({
    participationtypemask: z.number().int(),
    addressused: z.string().nullish(),
    _partyid_value: z.string().nullish(),
  })
  .catchall(z.json());
export type Party = z.infer<typeof Party>;
export const Parties = z.array(Party);

/** The related rows to read for the people on an activity. */
export const partiesOf = (activity: string) =>
  `${activity}_activity_parties($select=participationtypemask,addressused,_partyid_value)`;
