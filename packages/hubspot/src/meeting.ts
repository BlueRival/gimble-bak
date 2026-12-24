// The meeting handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/meetings/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import type { Meeting, MeetingCreate, MeetingUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { readWrite, unreadable } from './features.js';
import { type Link, linkedRecords } from './links.js';
import { meetingCreated, meetingLinks, meetingOf, meetingProperties } from './map/meeting.js';
import { objectHandler } from './object.js';
import { activityRelinks } from './relink.js';

const { listDeleted: _, ...handlers } = objectHandler<Meeting, MeetingCreate, MeetingUpdate, readonly Link[]>({
  objectType: 'meeting',
  path: 'meetings',
  modifiedProperty: 'hs_lastmodifieddate',
  links: (ctx, ids) => linkedRecords(ctx, meetingLinks, ids),
  read: meetingOf,
  properties: meetingProperties,
  created: meetingCreated,
  relinks: activityRelinks(meetingLinks),
});

/** HubSpot does not list deleted meetings: "not yet supported for object type 0-47" (seen on 2026-12-23). */
export const meetings: ObjectHandler<Meeting, MeetingCreate, MeetingUpdate> = handlers;

/** A field HubSpot requires on a meeting: given on create, and never emptied. */
const required = { readable: true, writable: 'always', requiredOnCreate: true, clearable: false } as const;

/**
 * What meetings support. A meeting links only to contacts, companies, deals and leads.
 * Its title, owner and start are required, because HubSpot requires them. HubSpot keeps no attendees and no all-day
 * flag, so a write may give them only empty.
 */
export const meetingFeatures: FeatureOf<'meeting'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  maxLinks: { user: 0, pipeline: 0, task: 0, call: 0, meeting: 0, note: 0, email: 0 },
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: required,
    startAt: required,
    endAt: required,
    allDay: unreadable,
    location: readWrite,
    attendees: unreadable,
    links: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
  },
};
