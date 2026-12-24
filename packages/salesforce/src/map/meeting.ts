// How Salesforce events become unified meetings and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_event.htm (Subject, Description, Location; IsAllDayEvent says whether ActivityDate or
// ActivityDateTime holds the start; StartDateTime and EndDateTime are sent in UTC; EndDate, read only, is the date of
// EndDateTime; DurationInMinutes is the length, and with IsAllDayEvent either it or EndDateTime may be given)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { type JsonObject, Meeting, type MeetingUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { SObject } from '../vendor/sobject.js';
import { linksOf, linksSent, ownerOf } from './activity.js';
import type { UnifiedFields } from './fields.js';
import {
  clearedSent,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  numberAt,
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';

const minuteMs = 60 * 1000;
const dayMs = 24 * 60 * minuteMs;

/** The unified fields that are one text field each and can be written, with the field. */
const textFields = { subject: 'Subject', body: 'Description', location: 'Location', ownerId: 'OwnerId' } as const;

/** The fields a write may empty, by API name. */
const meetingCleared: UnifiedFields = { Subject: 'subject', Description: 'body', Location: 'location' };

export const meetingUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  ...Object.fromEntries(Object.entries(textFields).map(([field, key]) => [key, field])),
  StartDateTime: 'startAt',
  ActivityDateTime: 'startAt',
  ActivityDate: 'startAt',
  EndDateTime: 'endAt',
  EndDate: 'endAt',
  DurationInMinutes: 'endAt',
  IsAllDayEvent: 'allDay',
  WhoId: 'links',
  WhatId: 'links',
};

/** Midnight UTC of a date, as milliseconds. */
const dayStart = (day: string | undefined) => (day === undefined ? undefined : Date.parse(`${day}T00:00:00Z`));
const msOf = (value: string | undefined) => {
  const instant = instantOf(value);
  return instant === undefined ? undefined : Date.parse(instant);
};
const instantAt = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString());

/** The start and end of an all-day meeting: midnight UTC of its first day, and of the day after its last. */
function allDayTimes(record: SObject) {
  const start = dayStart(text(record, 'ActivityDate')) ?? dayStart(text(record, 'StartDateTime')?.slice(0, 10));
  const last = dayStart(text(record, 'EndDate'));
  const end = last === undefined ? (start === undefined ? undefined : start + dayMs) : last + dayMs;
  return { start, end };
}

/** The start and end of a meeting at a time of day. With no end, it ends its length after it starts. */
function timedTimes(record: SObject) {
  const start = msOf(text(record, 'StartDateTime')) ?? msOf(text(record, 'ActivityDateTime'));
  const length = (numberAt(record, 'DurationInMinutes') ?? 0) * minuteMs;
  const end = msOf(text(record, 'EndDateTime')) ?? (start === undefined ? undefined : start + length);
  return { start, end };
}

function detailsOf(record: SObject) {
  const allDay = record['IsAllDayEvent'] === true;
  const { start, end } = allDay ? allDayTimes(record) : timedTimes(record);
  return {
    ...entry('subject', text(record, 'Subject')),
    ...entry('body', text(record, 'Description')),
    ...entry('ownerId', ownerOf(record)),
    ...entry('startAt', instantAt(start)),
    ...entry('endAt', instantAt(end)),
    allDay,
    ...entry('location', text(record, 'Location')),
  };
}

/**
 * The unified meeting of an event. A link to a record that has no unified type is left out. The attendees are not
 * read, so the list is empty.
 */
export function meetingOf(record: SObject, view: View): Meeting {
  return Meeting.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    ...detailsOf(record),
    links: linksOf(record),
    attendees: [],
  });
}

/** A write of a meeting, with the meeting as it is when the write changes its timing. */
export type MeetingWrite = MeetingUpdate & { readonly current?: Meeting | undefined };

const timingKeys = ['startAt', 'endAt', 'allDay'] as const;

/** Whether a write changes when the meeting is. */
export const changesTiming = (changes: MeetingUpdate) => timingKeys.some((key) => Object.hasOwn(changes, key));

interface Timing {
  readonly start: number;
  readonly end: number;
  readonly allDay: boolean;
}

/** The timing to send: the changes, with what they leave out taken from the meeting. A new end keeps the length. */
function timingOf({ current, ...changes }: MeetingWrite): Timing {
  const was = current ?? { startAt: '', endAt: '', allDay: false };
  const start = Date.parse(changes.startAt ?? was.startAt);
  const length = Date.parse(was.endAt) - Date.parse(was.startAt) || 0;
  const end = changes.endAt === undefined ? start + length : Date.parse(changes.endAt);
  return { start, end, allDay: changes.allDay ?? was.allDay };
}

function allDaySent({ start, end }: Timing): Part {
  if (start % dayMs !== 0) return invalid('startAt', 'An all-day meeting starts at midnight UTC. Send such a start.');
  if (end <= start || (end - start) % dayMs !== 0) {
    return invalid('endAt', 'An all-day meeting lasts whole days. Send an end at midnight UTC after the start.');
  }
  const date = new Date(start).toISOString().slice(0, 10);
  return { ok: true, value: { IsAllDayEvent: true, ActivityDate: date, DurationInMinutes: (end - start) / minuteMs } };
}

function timingSent(changes: MeetingWrite): Part {
  if (!changesTiming(changes)) return { ok: true, value: {} };
  const timing = timingOf(changes);
  if (Number.isNaN(timing.start)) return invalid('startAt', 'Send a start for the meeting.');
  if (timing.allDay) return allDaySent(timing);
  if (timing.end < timing.start) return invalid('endAt', 'A meeting ends after it starts. Send a later end.');
  const [start, end] = [new Date(timing.start).toISOString(), new Date(timing.end).toISOString()];
  return { ok: true, value: { IsAllDayEvent: false, StartDateTime: start, EndDateTime: end } };
}

function textsSent(changes: MeetingWrite): Part {
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  return { ok: true, value: Object.fromEntries(texts) };
}

/** The event fields to send for a create or an update of a meeting. The fields to clear are emptied first. */
export function meetingSent(changes: MeetingWrite, view: View, clear: readonly string[]): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(meetingCleared, clear, view) },
    textsSent(changes),
    timingSent(changes),
    linksSent(changes.links),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
