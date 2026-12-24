// How a meeting maps to and from a Pipedrive activity of type meeting. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /activities: due_date, due_time,
// duration, location, attendees with email, name, status, person_id and user_id, read with include_fields=attendees)
import type { JsonObject, Meeting, MeetingAttendee, MeetingUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { RemoteId } from '@gimble/server';
import type { VendorActivity, VendorAttendee } from '../vendor/activity.js';
import {
  activityCleared,
  type Edit,
  activitySent,
  activityUnified,
  baseOf,
  clockMs,
  durationSent,
  instantAt,
  momentSent,
  startOf,
} from './activity.js';
import type { UnifiedFields } from './fields.js';
import { clearedSent, entry, filled, invalid, joinParts, type Part, remoteIdOf, type View } from './record.js';
import { idSent } from './values.js';

const dayMs = 24 * 3600 * 1000;

const meetingCleared: UnifiedFields = { ...activityCleared, location: 'location' };

export const meetingUnified: UnifiedFields = {
  ...activityUnified,
  ...meetingCleared,
  due_date: 'startAt',
  due_time: 'startAt',
  duration: 'endAt',
  attendees: 'attendees',
};

const responses: Readonly<Record<string, MeetingAttendee['response']>> = {
  accepted: 'accepted',
  declined: 'declined',
  tentative: 'tentative',
  noreply: 'none',
  needsAction: 'none',
};

function refOf({ person_id: person, user_id: user }: VendorAttendee) {
  const contact = remoteIdOf(person);
  if (contact !== undefined) return { objectType: 'contact', id: RemoteId.parse(contact) } as const;
  const owner = remoteIdOf(user);
  return owner === undefined ? undefined : ({ objectType: 'user', id: RemoteId.parse(owner) } as const);
}

function attendeeOf(attendee: VendorAttendee): MeetingAttendee {
  const status = attendee.status ?? '';
  const response = Object.hasOwn(responses, status) ? responses[status] : undefined;
  return {
    ...entry('email', filled(attendee.email)),
    ...entry('name', filled(attendee.name)),
    ...entry('ref', refOf(attendee)),
    ...entry('response', response),
  };
}

/** A meeting with no time is all day; otherwise it ends its duration after it starts. */
export function meetingOf(activity: VendorActivity, view: View): Meeting {
  const start = startOf(activity);
  const allDay = !activity.due_time && activity.due_date !== undefined && activity.due_date !== null;
  const end = allDay ? start + dayMs : start + (clockMs(activity.duration) ?? 0);
  return {
    ...baseOf(activity, view),
    startAt: instantAt(start),
    endAt: instantAt(end),
    allDay,
    ...entry('location', filled(activity.location?.value)),
    attendees: (activity.attendees ?? []).map(attendeeOf),
  };
}

const lengthOf = ({ startAt, endAt }: Meeting) => Date.parse(endAt) - Date.parse(startAt);
const endOf = (endAt: string | undefined) => (endAt === undefined ? undefined : Date.parse(endAt));

interface Timing {
  readonly start: number;
  readonly end: number | undefined;
  readonly allDay: boolean;
}

/** The timing to send: the changes, with what they leave out taken from the meeting as it is. */
function timingOf(changes: MeetingUpdate, current: Meeting | undefined): Timing | undefined {
  if (!['startAt', 'endAt', 'allDay'].some((key) => Object.hasOwn(changes, key))) return undefined;
  const merged = { ...current, ...changes };
  const start = Date.parse(merged.startAt ?? '');
  const kept = changes.endAt === undefined && current !== undefined ? start + lengthOf(current) : undefined;
  return { start, end: kept ?? endOf(merged.endAt), allDay: merged.allDay ?? false };
}

function allDaySent({ start, end }: Timing): Part {
  if (start % dayMs !== 0) return invalid('startAt', 'An all-day meeting starts at midnight UTC. Send such a start.');
  if (end !== undefined && end - start !== dayMs) {
    return invalid('endAt', 'This CRM keeps an all-day meeting to one day. Send an end one day after the start.');
  }
  const date = new Date(start).toISOString().slice(0, 10);
  return { ok: true, value: { due_date: date, due_time: null, duration: null } };
}

function timingSent(timing: Timing | undefined): Part {
  if (timing === undefined) return { ok: true, value: {} };
  if (Number.isNaN(timing.start)) return invalid('startAt', 'Send a start for the meeting.');
  if (timing.allDay) return allDaySent(timing);
  const parts = [momentSent(timing.start)];
  if (timing.end !== undefined) parts.push(durationSent('endAt', timing.end - timing.start));
  return joinParts({}, parts);
}

const statuses: Readonly<Record<NonNullable<MeetingAttendee['response']>, string>> = {
  accepted: 'accepted',
  declined: 'declined',
  tentative: 'tentative',
  none: 'noreply',
};

function attendeeRefSent(path: string, ref: MeetingAttendee['ref']): Part {
  if (ref === undefined) return { ok: true, value: {} };
  const key = ref.objectType === 'contact' ? 'person_id' : ref.objectType === 'user' ? 'user_id' : undefined;
  if (key === undefined) return invalid(path, 'This CRM links an attendee to a contact or a user. Send one of those.');
  const sent = idSent(ref.id);
  return sent.ok ? { ok: true, value: { [key]: sent.value } } : invalid(path, sent.message);
}

function attendeesSent(attendees: readonly MeetingAttendee[] | undefined): Part {
  if (attendees === undefined) return { ok: true, value: {} };
  const sent: JsonObject[] = [];
  for (const [index, { email, name, ref, response }] of attendees.entries()) {
    const linked = attendeeRefSent(`attendees.${String(index)}.ref`, ref);
    if (!linked.ok) return linked;
    const status = response === undefined ? undefined : statuses[response];
    sent.push({ ...entry('email', email), ...entry('name', name), ...linked.value, ...entry('status', status) });
  }
  return { ok: true, value: { attendees: sent } };
}

/** The body of a create or an update of a meeting; an update takes the times it leaves out from `current`. */
export function meetingSent(
  changes: MeetingUpdate,
  _view: View,
  { clear, current }: Edit<Meeting>,
): Outcome<JsonObject> {
  return activitySent(clearedSent(meetingCleared, clear), changes, [
    timingSent(timingOf(changes, current)),
    { ok: true, value: entry('location', changes.location === undefined ? undefined : { value: changes.location }) },
    attendeesSent(changes.attendees),
  ]);
}
