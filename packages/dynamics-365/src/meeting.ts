// Appointments as unified meetings. Written from:
// reference/entities/appointment (subject, scheduledstart and scheduledend are required)
// How a write changes the attendees of an appointment that exists is not stated, so they are set on create only.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Meeting, MeetingCreate, MeetingUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, createOnly, kept, maxLinks, readWrite, required, unreadable } from './features.js';
import { meetingOf, meetingSent } from './map/meeting.js';
import { editOf, recordHandlers } from './records.js';
import { partiesOf } from './vendor/party.js';

const handlers = recordHandlers<Meeting, MeetingUpdate>({
  objectType: 'meeting',
  read: meetingOf,
  sent: meetingSent,
  columns: [],
  expand: partiesOf('appointment'),
});

export const meetings = {
  list: handlers.list,
  get: handlers.get,
  create: handlers.create,
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
} satisfies ObjectHandler<Meeting, MeetingCreate, MeetingUpdate>;

export const meetingFeatures: FeatureOf<'meeting'> = {
  ...common,
  searchFields: [],
  customFields: true,
  maxLinks,
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    startAt: required,
    endAt: required,
    allDay: kept,
    location: readWrite,
    attendees: createOnly,
    links: kept,
  },
};
