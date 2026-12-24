// How Salesforce calls become unified calls and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_task.htm (a call is a Task with TaskSubtype Call, which can be set on create and never
// updated; ActivityDate, a date with no time; CallType, a restricted picklist of Inbound, Internal and Outbound;
// CallDurationInSeconds, an int; CallDisposition, the result of the call as text of up to 255 characters)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { Call, type CallUpdate, type JsonObject } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { SObject } from '../vendor/sobject.js';
import { activityColumns, linksOf, linksSent, ownerOf } from './activity.js';
import type { UnifiedFields } from './fields.js';
import {
  clearedSent,
  currencySent,
  customSent,
  entry,
  joinParts,
  numberAt,
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';

/** The unified fields that are one text field each and can be written, with the field. */
const textFields = { subject: 'Subject', body: 'Description', ownerId: 'OwnerId', outcome: 'CallDisposition' } as const;

export const callUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  ...Object.fromEntries(Object.entries(textFields).map(([field, key]) => [key, field])),
  ActivityDate: 'at',
  CallType: 'direction',
  CallDurationInSeconds: 'durationSeconds',
  WhoId: 'links',
  WhatId: 'links',
};

/** The task rows that are calls. */
export const callFilter = "TaskSubtype = 'Call'";

/** The columns to read for a call. */
export const callColumns = activityColumns;

const directions = { inbound: 'Inbound', outbound: 'Outbound' } as const;

/** The start of a UTC day, as an instant. */
const dayStart = (day: string | undefined) => instantOf(day === undefined ? undefined : `${day}T00:00:00Z`);

/** When the call was made: its date, or else the day the call was logged. The CRM keeps no time of day. */
function atOf(record: SObject): string | undefined {
  return dayStart(text(record, 'ActivityDate') ?? instantOf(text(record, 'CreatedDate'))?.slice(0, 10));
}

function detailsOf(record: SObject) {
  return {
    ...entry('subject', text(record, 'Subject')),
    ...entry('body', text(record, 'Description')),
    ...entry('ownerId', ownerOf(record)),
    ...entry('at', atOf(record)),
    ...entry('direction', Object.entries(directions).find(([, value]) => value === text(record, 'CallType'))?.[0]),
    ...entry('durationSeconds', numberAt(record, 'CallDurationInSeconds')),
    ...entry('outcome', text(record, 'CallDisposition')),
  };
}

/** The unified call of a call. A link to a record that has no unified type is left out. */
export function callOf(record: SObject, view: View): Call {
  return Call.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    ...detailsOf(record),
    links: linksOf(record),
  });
}

/** A write of a call. A create also gives the closed status to save the new call with. */
export type CallWrite = CallUpdate & { readonly closedStatus?: string };

function detailsSent(changes: CallWrite): Part {
  const { at, direction, durationSeconds, closedStatus } = changes;
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  const value = {
    ...Object.fromEntries(texts),
    ...entry('ActivityDate', at === undefined ? undefined : new Date(at).toISOString().slice(0, 10)),
    ...entry('CallType', direction === undefined ? undefined : directions[direction]),
    ...entry('CallDurationInSeconds', durationSeconds),
    ...(closedStatus === undefined ? {} : { TaskSubtype: 'Call', Status: closedStatus }),
  };
  return { ok: true, value };
}

/** The task fields to send for a create or an update of a call. The fields to clear are emptied first. */
export function callSent(changes: CallWrite, view: View, clear: readonly string[]): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(callUnified, clear, view) },
    detailsSent(changes),
    linksSent(changes.links),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
