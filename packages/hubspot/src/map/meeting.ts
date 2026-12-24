// How HubSpot meetings become unified meetings and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/meetings/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/understanding-the-crm (object type ids)
import { Meeting, type MeetingUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Link, LinkSource } from '../links.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  type Created,
  customSent,
  entry,
  instant,
  joinSent,
  linksCreated,
  metaOf,
  type Sent,
  text,
  textSent,
  texts,
  type View,
} from './record.js';

const textProperties = {
  subject: 'hs_meeting_title',
  body: 'hs_meeting_body',
  ownerId: 'hubspot_owner_id',
  location: 'hs_meeting_location',
} as const;

/** The meeting properties that back unified fields, by property name. */
export const meetingUnified: UnifiedProperties = {
  ...Object.fromEntries(Object.entries(textProperties).map(([field, name]) => [name, field])),
  hs_meeting_start_time: 'startAt',
  hs_timestamp: 'startAt',
  hs_meeting_end_time: 'endAt',
  hs_createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

/** The objects a meeting links to: their object type ids, and the default type id of the association to them. */
const targets = [
  { objectType: 'contact', object: '0-1', typeId: 200 },
  { objectType: 'company', object: '0-2', typeId: 188 },
  { objectType: 'deal', object: '0-3', typeId: 212 },
  { objectType: 'lead', object: '0-136', typeId: 601, optional: true },
] as const;

/** Where the links of meetings are read from. */
export const meetingLinks: LinkSource = {
  object: '0-47',
  operation: 'meeting.associations',
  targets,
  refusal: 'A meeting in this CRM links only to contacts, companies, deals and leads.',
};

/**
 * The unified meeting of a HubSpot meeting, with the records it links to. HubSpot keeps no attendees and no all-day
 * flag. A meeting with no start time starts at its activity time, which HubSpot requires, and one with no end time ends
 * when it starts.
 */
export function meetingOf(record: VendorRecord, view: View, links: readonly Link[] = []): Meeting {
  const { properties } = record;
  const startAt =
    instant(text(properties, 'hs_meeting_start_time')) ??
    instant(text(properties, 'hs_timestamp')) ??
    instant(record.createdAt);
  return Meeting.parse({
    ...metaOf(record, view),
    ...texts(properties, textProperties),
    startAt,
    endAt: instant(text(properties, 'hs_meeting_end_time')) ?? startAt,
    allDay: false,
    attendees: [],
    links,
  });
}

/** The start is sent as the activity time too, because HubSpot asks for the two to match. */
function timesSent({ startAt, endAt }: MeetingUpdate): Sent {
  return {
    ...entry('hs_timestamp', startAt),
    ...entry('hs_meeting_start_time', startAt),
    ...entry('hs_meeting_end_time', endAt),
  };
}

/** The HubSpot properties to send for a create or an update of a meeting. Links are not properties. */
export function meetingProperties(changes: MeetingUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  return joinSent(meetingUnified, clear, [
    { ok: true, value: { ...textSent(changes, textProperties), ...timesSent(changes) } },
    customSent(changes.customFields, view.settings),
  ]);
}

/** What the create of a meeting sends besides its fields: its links. */
export function meetingCreated({ links = [] }: MeetingUpdate): Outcome<Created<readonly Link[]>> {
  return linksCreated(links, meetingLinks);
}
