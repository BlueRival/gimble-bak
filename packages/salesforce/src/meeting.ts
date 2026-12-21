import type { Meeting, MeetingCreate, MeetingUpdate, ObjectCapabilities, RemoteId } from 'gimble';
import type { CallContext, ObjectHandler, Outcome } from 'gimble/connector';
import { deletedWindowDays, readWrite, unreadable } from './features.js';
import { activityColumns } from './map/activity.js';
import { changesTiming, meetingOf, meetingSent, type MeetingWrite } from './map/meeting.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Meeting, MeetingWrite>({
  objectType: 'meeting',
  sobject: 'Event',
  read: meetingOf,
  sent: meetingSent,
  columns: activityColumns,
});

/** The change to send, with the meeting as it is when the change moves it, so that what it leaves out is kept. */
async function withCurrent(ctx: CallContext, id: RemoteId, changes: MeetingUpdate): Promise<Outcome<MeetingWrite>> {
  if (!changesTiming(changes)) return { ok: true, value: changes };
  const current = await handlers.get(ctx, id, undefined);
  return current.ok ? { ok: true, value: { ...changes, current: current.value } } : current;
}

export const meetings: ObjectHandler<Meeting, MeetingCreate, MeetingUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: (ctx, input) => handlers.create(ctx, input),
  update: async (ctx, id, edit) => {
    const changes = await withCurrent(ctx, id, edit.changes);
    if (!changes.ok) return changes;
    return handlers.update(ctx, id, { changes: changes.value, clear: edit.options.clear ?? [] });
  },
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
};

const kept = { ...readWrite, clearable: false };
const timing = { ...kept, requiredOnCreate: true };
const none = 0;

/**
 * What meetings support. A meeting is an event. It links to one contact or lead, and one company or deal. An all-day
 * meeting starts at midnight UTC and lasts whole days. The attendees are not read or written yet, and a meeting keeps
 * no HTML body.
 */
export const meetingFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  maxLinks: { user: none, pipeline: none, task: none, call: none, meeting: none, note: none, email: none },
  fields: {
    subject: readWrite,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    startAt: timing,
    endAt: timing,
    allDay: kept,
    location: readWrite,
    attendees: unreadable,
    links: { ...kept, requiredOnCreate: true },
  },
};
