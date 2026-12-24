// How Zoho CRM events become unified meetings and back, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Event_Title, All_day, Start_DateTime,
// End_DateTime; Participants by type and participant)
// https://help.zoho.com/portal/en/community/topic/, page
// kaizen-8-handling-recurrence-and-participants-in-the-events-module-via-api
// (Venue; an email participant has the address as its participant; an update replaces the participants it does not
// name; $send_notification false sends no invitations)
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/record/participants.ts (Email, name,
// status)
// The times of an all-day event are not stated. They are sent as the first and the last minute of its days in the time
// zone of the account, and read by their dates.
import { type JsonObject, type JsonValue, Meeting, type MeetingAttendee, type MeetingUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { type Participant, Participants } from '../vendor/participant.js';
import type { Row } from '../vendor/record.js';
import { activityUnified, baseOf, baseSent, linksSent } from './activity.js';
import type { UnifiedFields } from './fields.js';
import {
  clearedSent,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf, wallTime, zohoTime } from './time.js';

const dayMs = 24 * 60 * 60 * 1000;

export const meetingUnified: UnifiedFields = {
  ...activityUnified,
  Event_Title: 'subject',
  Start_DateTime: 'startAt',
  End_DateTime: 'endAt',
  All_day: 'allDay',
  Venue: 'location',
  Participants: 'attendees',
};

const responses = new Set(['accepted', 'declined', 'tentative']);
const refTypes = new Set(['contact', 'lead', 'user']);

function attendeeOf({ type, participant, Email: email, name, status }: Participant) {
  const response = status?.toLowerCase() ?? '';
  const address = email ?? (type === 'email' ? participant : undefined);
  return {
    ...entry('email', address),
    ...entry('name', name ?? undefined),
    ...entry('ref', refTypes.has(type) ? { objectType: type, id: participant } : undefined),
    ...entry('response', responses.has(response) ? response : undefined),
  };
}

const attendeesOf = (value: JsonValue | undefined) => (Participants.safeParse(value).data ?? []).map(attendeeOf);

/** Midnight UTC of the date in a Zoho time, whatever its offset. */
const dayOf = (time: string | undefined) => Date.parse(`${time?.slice(0, 10) ?? ''}T00:00:00Z`);

/** The end of an all-day event: the midnight after its last day. An end at midnight is that already. */
function lastDayEnd(start: number, end: string | undefined): number {
  const day = dayOf(end);
  if (Number.isNaN(day)) return start + dayMs;
  return end?.slice(11, 16) === '00:00' && day > start ? day : day + dayMs;
}

const at = (ms: number) => (Number.isNaN(ms) ? undefined : new Date(ms).toISOString());

function timesOf(record: Row) {
  const [from, to] = [text(record, 'Start_DateTime'), text(record, 'End_DateTime')];
  const allDay = record['All_day'] === true;
  const start = allDay ? at(dayOf(from)) : instantOf(from);
  const end = allDay ? at(lastDayEnd(dayOf(from), to)) : (instantOf(to) ?? start);
  return { ...entry('startAt', start), ...entry('endAt', end), allDay };
}

/** The unified meeting of an event. */
export function meetingOf(record: Row, view: View): Meeting {
  return Meeting.parse({
    ...baseOf(record),
    customFields: readCustom(record, view),
    ...entry('subject', text(record, 'Event_Title')),
    ...timesOf(record),
    ...entry('location', text(record, 'Venue')),
    attendees: attendeesOf(record['Participants']),
  });
}

/** A write of a meeting, with the meeting as it is when the write changes its times. */
export type MeetingWrite = MeetingUpdate & { readonly current?: Meeting };

/** Whether a write changes when the meeting is. */
export const changesTimes = (changes: MeetingUpdate) =>
  changes.startAt !== undefined || changes.endAt !== undefined || changes.allDay !== undefined;

function allDaySent([start, end]: readonly [number, number], { settings }: View): Part {
  if (start % dayMs !== 0) return invalid('startAt', 'An all-day meeting starts at midnight UTC. Send such a start.');
  if (end <= start || end % dayMs !== 0) {
    return invalid('endAt', 'An all-day meeting lasts whole days. Send an end at midnight UTC after the start.');
  }
  const last = end - 60_000;
  const wall = (ms: number) => wallTime(ms, settings.timeZone);
  return { ok: true, value: { All_day: true, Start_DateTime: wall(start), End_DateTime: wall(last) } };
}

interface Timing {
  readonly start: number;
  readonly end: number;
  readonly allDay: boolean;
}

const noTimes = { startAt: '', endAt: '', allDay: false };

/** The times a write asks for, with what it leaves out taken from the meeting. A new start keeps the length. */
function timingOf(changes: MeetingUpdate, current: Meeting | undefined): Timing {
  const was = current ?? noTimes;
  const { startAt = was.startAt, endAt, allDay = was.allDay } = changes;
  const start = Date.parse(startAt);
  const length = Date.parse(was.endAt) - Date.parse(was.startAt);
  return { start, end: endAt === undefined ? start + length : Date.parse(endAt), allDay };
}

function timesSent(changes: MeetingWrite, view: View): Part {
  if (!changesTimes(changes)) return { ok: true, value: {} };
  const { start, end, allDay } = timingOf(changes, changes.current);
  if (Number.isNaN(start) || Number.isNaN(end)) return invalid('startAt', 'Send the start and the end of the meeting.');
  if (allDay) return allDaySent([start, end], view);
  if (end < start) return invalid('endAt', 'A meeting ends after it starts. Send a later end.');
  const [from, to] = [new Date(start).toISOString(), new Date(end).toISOString()];
  return { ok: true, value: { All_day: false, Start_DateTime: zohoTime(from), End_DateTime: zohoTime(to) } };
}

function participantOf({ ref, email }: MeetingAttendee): JsonObject | undefined {
  if (ref !== undefined && refTypes.has(ref.objectType)) return { type: ref.objectType, participant: ref.id };
  return email === undefined ? undefined : { type: 'email', participant: email };
}

function attendeesSent(attendees: MeetingUpdate['attendees']): Part {
  if (attendees === undefined) return { ok: true, value: {} };
  const participants: JsonObject[] = [];
  for (const [index, attendee] of attendees.entries()) {
    const participant = participantOf(attendee);
    if (participant === undefined) {
      return invalid(`attendees.${String(index)}`, 'Give the contact, lead or user, or an email address.');
    }
    participants.push(participant);
  }
  return { ok: true, value: { Participants: participants, $send_notification: false } };
}

/** The event fields to send for a create or an update of a meeting. The fields to clear are emptied first. */
export function meetingSent(write: MeetingWrite, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = { ...entry('Event_Title', write.subject), ...baseSent(write), ...entry('Venue', write.location) };
  return joinParts([
    { ok: true, value: clearedSent(meetingUnified, clear, view) },
    { ok: true, value: plain },
    timesSent(write, view),
    attendeesSent(write.attendees),
    linksSent(write.links),
    customSent(write.customFields, view),
    currencySent(view, [], write.customFields),
  ]);
}
