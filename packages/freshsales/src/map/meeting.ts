// How appointments become unified meetings and back, written from these sections of
// https://developers.freshworks.com/crm/api/:
// #appointments (from_date and end_date are dates when is_allday is true; creater_id; the attendees and their names are
// beside the appointment)
// #create_appointment (appointment_attendees_attributes)
// The end date of an all-day appointment is taken as its last day, which the docs do not state.
import { type JsonObject, Meeting, type MeetingAttendee, type MeetingUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { USER_TYPE } from '../api.js';
import { type Body, Id, type Row } from '../vendor/record.js';
import { linksOf, linksSent } from './activity.js';
import type { UnifiedFields } from './fields.js';
import {
  baseOf,
  clearedSent,
  type Edit,
  entry,
  idPart,
  invalid,
  joinParts,
  linkedId,
  type Part,
  text,
  valueAt,
  type View,
} from './record.js';
import { dateOf, instantOf, timeSent } from './time.js';

const dayMs = 24 * 60 * 60 * 1000;
const meetingCleared: UnifiedFields = { description: 'body', location: 'location' };

const Attendees = z.array(z.looseObject({ id: Id, attendee: z.looseObject({ type: z.string(), id: Id }) }));
const People = z.array(z.looseObject({ id: Id, display_name: z.string().nullish() }));
const Joined = z.array(z.object({ type: z.enum(['user', 'contact']), id: Id, name: z.string().optional() }));

const listOf = { user: 'users', contact: 'contacts' } as const;

/** An appointment with its attendees and their names inside it. They come beside it, for a page all together. */
export function meetingJoined(row: Row, body: Body | undefined): Row {
  const own = Id.array().safeParse(valueAt(row, 'appointment_attendee_ids')).data;
  const every = Attendees.safeParse(body?.['appointment_attendees']).data;
  if (own === undefined || body === undefined) return row;
  const attendees = (every ?? []).flatMap(({ id, attendee: { type, id: personId } }) => {
    if (!own.includes(id) || (type !== 'user' && type !== 'contact')) return [];
    const people = People.safeParse(body[listOf[type]]).data ?? [];
    const name = people.find((person) => person.id === personId)?.display_name;
    return [{ type, id: personId, ...(name ? { name } : {}) }];
  });
  return { ...row, attendees };
}

const attendeesOf = (record: Row): readonly MeetingAttendee[] =>
  (Joined.safeParse(valueAt(record, 'attendees')).data ?? []).map(({ type, id, name }) => ({
    ...entry('name', name),
    ref: { objectType: type, id },
  }));

const midnight = (date: string | undefined, days: number) =>
  date === undefined ? undefined : instantOf(new Date(Date.parse(date) + days * dayMs).toISOString());

function timesOf(record: Row) {
  const [from, to] = [text(record, 'from_date'), text(record, 'end_date')];
  if (record['is_allday'] !== true) return { startAt: instantOf(from), endAt: instantOf(to), allDay: false };
  return { startAt: midnight(dateOf(from), 0), endAt: midnight(dateOf(to), 1), allDay: true };
}

/** The unified meeting, or undefined for an appointment without a start or an end. */
export function meetingOf(record: Row, view: View): Meeting | undefined {
  const times = timesOf(record);
  if (times.startAt === undefined || times.endAt === undefined) return undefined;
  return Meeting.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'title')),
    ...entry('body', text(record, 'description')),
    ...entry('ownerId', linkedId(record, 'creater_id')),
    ...times,
    ...entry('location', text(record, 'location')),
    attendees: attendeesOf(record),
    links: linksOf(record),
  });
}

type Times = Pick<MeetingUpdate, 'startAt' | 'endAt' | 'allDay'>;

/** Whether a change needs the times the meeting has: they are sent together. */
export const changesTimes = ({ startAt, endAt, allDay }: Times) =>
  startAt !== undefined || endAt !== undefined || allDay !== undefined;

function daysSent(start: number, end: number): Part {
  const wrong = [['startAt', start] as const, ['endAt', end] as const].find(([, time]) => time % dayMs !== 0);
  if (wrong !== undefined) return invalid(wrong[0], 'An all-day meeting starts and ends at midnight UTC.');
  if (end === start) return invalid('endAt', 'An all-day meeting ends at the midnight after its last day.');
  const [first, last] = [start, end - dayMs].map((time) => new Date(time).toISOString().slice(0, 10));
  return { ok: true, value: { ...entry('from_date', first), ...entry('end_date', last), is_allday: true } };
}

function timesSent(changes: Times, current: Times | undefined): Part {
  if (!changesTimes(changes)) return { ok: true, value: {} };
  const { startAt = '', endAt = '', allDay } = { ...current, ...changes };
  const [start, end] = [Date.parse(startAt), Date.parse(endAt)];
  if (Number.isNaN(start) || Number.isNaN(end)) return invalid('startAt', 'Give the start and the end of the meeting.');
  if (end < start) return invalid('endAt', 'A meeting ends after it starts. Send a later end.');
  if (allDay === true) return daysSent(start, end);
  return { ok: true, value: { from_date: timeSent(startAt), end_date: timeSent(endAt), is_allday: false } };
}

const attendeeTypes = new Map([
  ['user', USER_TYPE],
  ['contact', 'Contact'],
]);

function attendeeSent({ ref }: MeetingAttendee, path: string): Part {
  const type = attendeeTypes.get(ref?.objectType ?? '');
  if (type === undefined) {
    return invalid(path, 'This CRM keeps attendees that are records. Give the contact or the user.');
  }
  return joinParts([{ ok: true, value: { attendee_type: type } }, idPart(path, 'attendee_id', ref?.id)]);
}

function attendeesSent(attendees: MeetingUpdate['attendees']): Part {
  const sent: JsonObject[] = [];
  for (const [index, attendee] of (attendees ?? []).entries()) {
    const part = attendeeSent(attendee, `attendees.${String(index)}`);
    if (!part.ok) return part;
    sent.push(part.value);
  }
  return { ok: true, value: sent.length === 0 ? {} : { appointment_attendees_attributes: sent } };
}

export function meetingSent(changes: MeetingUpdate, view: View, { clear, current }: Edit): Outcome<JsonObject> {
  const plain = {
    ...entry('title', changes.subject),
    ...entry('description', changes.body),
    ...entry('location', changes.location),
  };
  return joinParts([
    clearedSent(meetingCleared, clear),
    { ok: true, value: plain },
    timesSent(changes, current && meetingOf(current, view)),
    attendeesSent(changes.attendees),
    linksSent(changes.links),
  ]);
}
