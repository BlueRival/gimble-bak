// The call handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/calls/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import type { Call, CallCreate, CallUpdate, RemoteId } from '@gimble/server';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/server/connector';
import { readWrite, unreadable } from './features.js';
import { type Link, linkedRecords } from './links.js';
import { callCreated, callLinks, callOf, callProperties } from './map/call.js';
import { entry } from './map/record.js';
import { objectHandler } from './object.js';
import { activityRelinks } from './relink.js';

const base = objectHandler<Call, CallCreate, CallUpdate, readonly Link[]>({
  objectType: 'call',
  path: 'calls',
  modifiedProperty: 'hs_lastmodifieddate',
  links: (ctx, ids) => linkedRecords(ctx, callLinks, ids),
  read: callOf,
  properties: callProperties,
  created: callCreated,
  relinks: activityRelinks(callLinks),
});

/**
 * The changes with both the phone and the direction when only one of them is given. HubSpot keeps the number called
 * and the number calling, and the direction says which of them is the phone, so the other half is read from the call.
 */
async function withBoth(ctx: CallContext, id: RemoteId, changes: CallUpdate): Promise<Outcome<CallUpdate>> {
  if ((changes.phone === undefined) === (changes.direction === undefined)) return { ok: true, value: changes };
  const kept = await base.get(ctx, id, {});
  if (!kept.ok) return kept;
  const { phone, direction } = kept.value;
  return { ok: true, value: { ...entry('phone', phone), ...entry('direction', direction), ...changes } };
}

export const calls: ObjectHandler<Call, CallCreate, CallUpdate> = {
  ...base,
  update: async (ctx, id, { changes, options }) => {
    const both = await withBoth(ctx, id, changes);
    return both.ok ? base.update(ctx, id, { changes: both.value, options }) : both;
  },
};

/**
 * What calls support. A call links only to contacts, companies, deals and leads. Its
 * time is required, because `hs_timestamp` is. The phone is the other party's number, so a create sends it with
 * the direction, and it is never emptied, because HubSpot keeps both numbers. A direction cannot be emptied: HubSpot
 * takes the empty value and keeps the old one.
 */
export const callFeatures: FeatureOf<'call'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  maxLinks: { user: 0, pipeline: 0, task: 0, call: 0, meeting: 0, note: 0, email: 0 },
  fields: {
    subject: readWrite,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: readWrite,
    at: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
    direction: { ...readWrite, clearable: false },
    durationSeconds: readWrite,
    outcome: readWrite,
    phone: { readable: true, writable: 'always', requiredOnCreate: false, clearable: false },
    links: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
  },
};
