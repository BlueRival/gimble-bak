// The meeting handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/meetings/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import type { Meeting, MeetingCreate, MeetingUpdate, ObjectCapabilities } from 'gimble';
import type { ObjectHandler } from 'gimble/connector';
import { readWrite, unreadable } from './features.js';
import { type Link, linkedRecords } from './links.js';
import { meetingCreated, meetingLinks, meetingOf, meetingProperties } from './map/meeting.js';
import { objectHandler } from './object.js';

export const meetings: ObjectHandler<Meeting, MeetingCreate, MeetingUpdate> = objectHandler<
  Meeting,
  MeetingCreate,
  MeetingUpdate,
  readonly Link[]
>({
  objectType: 'meeting',
  path: 'meetings',
  modifiedProperty: 'hs_lastmodifieddate',
  links: (ctx, ids) => linkedRecords(ctx, meetingLinks, ids),
  read: meetingOf,
  properties: meetingProperties,
  created: meetingCreated,
});

/** A field HubSpot requires on a meeting: given on create, and never emptied. */
const required = { readable: true, writable: 'always', requiredOnCreate: true, clearable: false } as const;

/**
 * What meetings support. A meeting links only to contacts, companies and deals, and only when it is created. Its title,
 * owner and start are required, because HubSpot requires them. HubSpot keeps no attendees and no all-day flag, so a
 * write may give them only empty.
 */
export const meetingFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  maxLinks: { user: 0, lead: 0, pipeline: 0, task: 0, call: 0, meeting: 0, note: 0, email: 0 },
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
    links: { readable: true, writable: 'create_only', requiredOnCreate: true, clearable: false },
  },
};
