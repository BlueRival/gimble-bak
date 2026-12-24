// How Zoho CRM calls become unified calls and back, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Call_Type: Inbound, Outbound or Missed;
// Call_Start_Time; Call_Duration "in HH:mm format")
// https://help.zoho.com/portal/en/community/topic/kaizen-38-calls-api (Call_Duration "in the hh:mm format")
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/record/field.ts (Call_Duration_in_seconds,
// Call_Result)
// The help pages for users write a duration in minutes and seconds, so the length is read from the field in seconds.
import { Call, type CallUpdate, type JsonObject } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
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
  numberAt,
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf, zohoTime } from './time.js';

export const callUnified: UnifiedFields = {
  ...activityUnified,
  Subject: 'subject',
  Call_Type: 'direction',
  Call_Start_Time: 'at',
  Call_Duration: 'durationSeconds',
  Call_Duration_in_seconds: 'durationSeconds',
  Call_Result: 'outcome',
};

/** The columns a query needs for the length: not every account lists the field in seconds. */
export const callColumns = ['Call_Duration_in_seconds'];

const types = { inbound: 'Inbound', outbound: 'Outbound' } as const;
const directions = new Map([
  ['Inbound', 'inbound'],
  ['Outbound', 'outbound'],
  // A missed call is one that came in.
  ['Missed', 'inbound'],
]);

function secondsOf(record: Row): number | undefined {
  const seconds = numberAt(record, 'Call_Duration_in_seconds');
  return seconds !== undefined && Number.isInteger(seconds) && seconds >= 0 ? seconds : undefined;
}

/** The unified call of a call. */
export function callOf(record: Row, view: View): Call {
  return Call.parse({
    ...baseOf(record),
    customFields: readCustom(record, view),
    ...entry('subject', text(record, 'Subject')),
    ...entry('at', instantOf(text(record, 'Call_Start_Time')) ?? instantOf(text(record, 'Created_Time'))),
    ...entry('direction', directions.get(text(record, 'Call_Type') ?? '')),
    ...entry('durationSeconds', secondsOf(record)),
    ...entry('outcome', text(record, 'Call_Result')),
  });
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

function durationSent(seconds: number | undefined): Part {
  if (seconds === undefined) return { ok: true, value: {} };
  if (seconds % 60 !== 0 || seconds === 0) {
    return invalid('durationSeconds', 'This CRM keeps the length of a call in whole minutes, from one minute up.');
  }
  const minutes = seconds / 60;
  return { ok: true, value: { Call_Duration: `${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}` } };
}

/** The call fields to send for a create or an update of a call. The fields to clear are emptied first. */
export function callSent(changes: CallUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { subject, at, direction, outcome } = changes;
  const plain = {
    ...entry('Subject', subject),
    ...baseSent(changes),
    ...entry('Call_Type', direction === undefined ? undefined : types[direction]),
    ...entry('Call_Start_Time', at === undefined ? undefined : zohoTime(at)),
    ...entry('Call_Result', outcome),
  };
  return joinParts([
    { ok: true, value: clearedSent(callUnified, clear, view) },
    { ok: true, value: plain },
    durationSent(changes.durationSeconds),
    linksSent(changes.links),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
