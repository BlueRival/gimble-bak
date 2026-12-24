// The people on an activity, written from:
// activityparty-entity
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { lookupTableAt } from '../api.js';
import { objectTypeOf } from '../tables.js';
import { Parties, type Party } from '../vendor/party.js';
import type { Row } from '../vendor/record.js';

const tableNote = lookupTableAt('_partyid_value');

/** The people of these types on an activity. */
export const partiesAt = (record: Row, column: string, types: ReadonlySet<number>): readonly Party[] =>
  (Parties.safeParse(record[column]).data ?? []).filter(({ participationtypemask: type }) => types.has(type));

/** The unified record a person on an activity is, when they are one. */
export function refOf(party: Party) {
  const { _partyid_value: id, [tableNote]: table } = party;
  const objectType = typeof table === 'string' ? objectTypeOf(table) : undefined;
  return objectType === undefined || !id ? undefined : { objectType, id };
}
