// The writes that make a deal's contact roles match its contacts. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/
// sforce_api_objects_opportunitycontactrole.htm (OpportunityId, ContactId and IsPrimary; each opportunity has only
// one primary contact; create, update and delete)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/ (the REST API Developer Guide), pages
// resources_composite_sobjects_collections_create.htm, resources_composite_sobjects_collections_update.htm and
// resources_composite_sobjects_collections_delete.htm (POST and PATCH composite/sobjects with allOrNone and records,
// each with attributes.type, the update with the id; DELETE composite/sobjects?ids=...&allOrNone=true; up to 200
// records or ids each)
import type { JsonObject } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { restPath } from '../api.js';
import type { Subrequest } from '../composite.js';
import { invalid } from './record.js';

/** One contact role of a deal. */
export const RoleRow = z.looseObject({ Id: z.string(), ContactId: z.string(), IsPrimary: z.boolean() });
export type RoleRow = z.infer<typeof RoleRow>;

/** The most records one sObject Collections call takes. */
const collectionLimit = 200;
const collection = restPath('composite/sobjects');
const attributes = { type: 'OpportunityContactRole' };

/** The roles to remove, the flags to change, and the contacts to add. */
function planOf(existing: readonly RoleRow[], wanted: readonly string[]) {
  const contacts = [...new Set(wanted)];
  const [primary] = contacts;
  const kept = existing.filter(({ ContactId }) => contacts.includes(ContactId));
  const first = kept.find(({ ContactId }) => ContactId === primary);
  const flags = kept
    .filter((row) => row.IsPrimary !== (row === first))
    .map((row) => ({ id: row.Id, primary: row === first }));
  return {
    removed: existing.filter(({ ContactId }) => !contacts.includes(ContactId)).map(({ Id }) => Id),
    flags: [...flags.filter(({ primary: on }) => !on), ...flags.filter(({ primary: on }) => on)],
    added: contacts.filter((contact) => !existing.some(({ ContactId }) => ContactId === contact)),
    primary,
  };
}

type Plan = ReturnType<typeof planOf>;

/** The body of a create or an update of a collection: all records or none. */
const records = (rows: readonly JsonObject[]): JsonObject => ({ allOrNone: true, records: rows });

const removing = ({ removed }: Plan): Subrequest => ({
  method: 'DELETE',
  url: `${collection}?ids=${removed.join(',')}&allOrNone=true`,
  referenceId: 'removedRoles',
});

const flagging = ({ flags }: Plan): Subrequest => ({
  method: 'PATCH',
  url: collection,
  referenceId: 'flaggedRoles',
  body: records(flags.map(({ id, primary }) => ({ attributes, id, IsPrimary: primary }))),
});

const adding = ({ added, primary }: Plan, deal: string): Subrequest => ({
  method: 'POST',
  url: collection,
  referenceId: 'addedRoles',
  body: records(
    added.map((contact) => ({ attributes, OpportunityId: deal, ContactId: contact, IsPrimary: contact === primary })),
  ),
});

/**
 * The subrequests that make the roles of a deal match `wanted`, the first contact primary: remove the roles of the
 * contacts left out, move the primary flag (off the old one first), and add roles for the new contacts. A role of a
 * kept contact keeps its other values. `deal` is the deal's id, or the reference of a deal the same call creates.
 */
export function roleWrites(
  deal: string,
  existing: readonly RoleRow[],
  wanted: readonly string[],
): Outcome<readonly Subrequest[]> {
  const plan = planOf(existing, wanted);
  const { removed, flags, added } = plan;
  if (Math.max(removed.length, flags.length, added.length) > collectionLimit)
    return invalid(
      'contactIds',
      `A deal can gain or lose at most ${collectionLimit} contacts in one write. Write them in smaller steps.`,
    );
  const writes = [
    removed.length > 0 ? [removing(plan)] : [],
    flags.length > 0 ? [flagging(plan)] : [],
    added.length > 0 ? [adding(plan, deal)] : [],
  ];
  return { ok: true, value: writes.flat() };
}
