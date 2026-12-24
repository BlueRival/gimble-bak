// How appointments become unified meetings and back, written from:
// reference/entities/appointment (scheduledstart, scheduledend, isalldayevent, location)
// activityparty-entity (required and optional attendees)
// How the times of an all-day appointment are stored is not stated. They are sent as midnight UTC, and read as the
// midnight UTC nearest to them, which is right for a midnight of any time zone up to twelve hours from UTC.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { type JsonObject, Meeting, type MeetingAttendee, type MeetingUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { tableOf } from '../tables.js';
import type { Party } from '../vendor/party.js';
import type { Row } from '../vendor/record.js';
import { appointmentUnified, linksSent, linksWith, regarding } from './activity.js';
import { baseOf, ownerSent } from './base.js';
import { linkSent } from './links.js';
import { partiesAt, refOf } from './party.js';
import {
  clearedSent,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  type Part,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';

const dayMs = 24 * 60 * 60 * 1000;
const partyColumn = 'appointment_activity_parties';
const requiredAttendee = 5;
const attendeeTypes: ReadonlySet<number> = new Set([requiredAttendee, 6]);
const refTypes: ReadonlySet<string> = new Set(['contact', 'lead', 'user', 'company']);

const attendeeOf = (party: Party) => ({
  ...entry('email', party.addressused ?? undefined),
  ...entry('ref', refOf(party)),
});

const nearestDay = (time: string) => new Date(Math.round(Date.parse(time) / dayMs) * dayMs).toISOString();

function timesOf(record: Row) {
  const start = instantOf(text(record, 'scheduledstart')) ?? instantOf(text(record, 'createdon'));
  const end = instantOf(text(record, 'scheduledend')) ?? start;
  const allDay = record['isalldayevent'] === true;
  if (!allDay || start === undefined || end === undefined) return { startAt: start, endAt: end, allDay };
  return { startAt: nearestDay(start), endAt: nearestDay(end), allDay };
}

/** The unified meeting of an appointment. */
export function meetingOf(record: Row, view: View): Meeting {
  const attendees = partiesAt(record, partyColumn, attendeeTypes);
  return Meeting.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'subject')),
    ...entry('body', text(record, 'description')),
    ...timesOf(record),
    ...entry('location', text(record, 'location')),
    attendees: attendees.map(attendeeOf),
    links: linksWith(record, attendees),
  });
}

function timesSent({ startAt, endAt, allDay }: MeetingUpdate): Part {
  const wrong = [['startAt', startAt] as const, ['endAt', endAt] as const].find(
    ([, time]) => allDay === true && time !== undefined && Date.parse(time) % dayMs !== 0,
  );
  if (wrong !== undefined) return invalid(wrong[0], 'An all-day meeting starts and ends at midnight UTC.');
  if (startAt !== undefined && endAt !== undefined && Date.parse(endAt) < Date.parse(startAt)) {
    return invalid('endAt', 'A meeting ends after it starts. Send a later end.');
  }
  const value = {
    ...entry('scheduledstart', startAt),
    ...entry('scheduledend', endAt),
    ...entry('isalldayevent', allDay),
  };
  return { ok: true, value };
}

function partySent({ ref }: MeetingAttendee, index: number): Part {
  const path = `attendees.${String(index)}`;
  const table = ref === undefined || !refTypes.has(ref.objectType) ? undefined : tableOf(ref.objectType);
  if (ref === undefined || table === undefined) {
    return invalid(path, 'This CRM keeps attendees that are records. Give the contact, lead, user or company.');
  }
  return linkSent(path, `partyid_${table.name}`, { table, id: ref.id });
}

function attendeesSent(attendees: MeetingUpdate['attendees']): Part {
  const parties: JsonObject[] = [];
  for (const [index, attendee] of (attendees ?? []).entries()) {
    const party = partySent(attendee, index);
    if (!party.ok) return party;
    parties.push({ ...party.value, participationtypemask: requiredAttendee });
  }
  return { ok: true, value: parties.length === 0 ? {} : { [partyColumn]: parties } };
}

/** The appointment columns to send for a create or an update of a meeting. The fields to clear are emptied first. */
export function meetingSent(changes: MeetingUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = {
    ...entry('subject', changes.subject),
    ...entry('description', changes.body),
    ...entry('location', changes.location),
  };
  return joinParts([
    { ok: true, value: clearedSent(appointmentUnified, clear) },
    { ok: true, value: plain },
    timesSent(changes),
    attendeesSent(changes.attendees),
    ownerSent(changes.ownerId),
    linksSent(changes.links, regarding('appointment')),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
