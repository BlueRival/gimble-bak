// The call handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/calls/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import type { Call, CallCreate, CallUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { readWrite, unreadable } from './features.js';
import { type Link, linkedRecords } from './links.js';
import { callCreated, callLinks, callOf, callProperties } from './map/call.js';
import { objectHandler } from './object.js';
import { activityRelinks } from './relink.js';

export const calls: ObjectHandler<Call, CallCreate, CallUpdate> = objectHandler<
  Call,
  CallCreate,
  CallUpdate,
  readonly Link[]
>({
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
 * What calls support. A call links only to contacts, companies, deals and leads. Its
 * time is required, because `hs_timestamp` is. The phone is the other party's number, so a write sends it with the
 * direction, and it is never emptied, because HubSpot keeps both numbers.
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
    direction: readWrite,
    durationSeconds: readWrite,
    outcome: readWrite,
    phone: { readable: true, writable: 'always', requiredOnCreate: false, clearable: false },
    links: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
  },
};
