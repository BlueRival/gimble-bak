// How phone calls become unified calls and back, written from:
// reference/entities/phonecall (directioncode true is outgoing; actualstart; scheduledstart;
// actualdurationminutes, a whole number of minutes; phonenumber)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { Call, type CallUpdate, type JsonObject } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Row } from '../vendor/record.js';
import { linksSent, linksWith, phonecallUnified, regarding } from './activity.js';
import { baseOf, ownerSent } from './base.js';
import { partiesAt } from './party.js';
import {
  clearedSent,
  countAt,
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

/** Who called, and who was called. */
const callers: ReadonlySet<number> = new Set([1, 2]);

/** When the call was: as planned, else as it began, else when the record was made. */
const momentOf = (record: Row) =>
  ['scheduledstart', 'actualstart', 'createdon']
    .map((column) => instantOf(text(record, column)))
    .find((moment) => moment !== undefined);

function directionOf(record: Row) {
  const outgoing = record['directioncode'];
  if (typeof outgoing !== 'boolean') return undefined;
  return outgoing ? 'outbound' : 'inbound';
}

/** The unified call of a phone call. */
export function callOf(record: Row, view: View): Call {
  const minutes = countAt(record, 'actualdurationminutes');
  return Call.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'subject')),
    ...entry('body', text(record, 'description')),
    ...entry('at', momentOf(record)),
    ...entry('direction', directionOf(record)),
    ...entry('durationSeconds', minutes === undefined ? undefined : minutes * 60),
    ...entry('phone', text(record, 'phonenumber')),
    links: linksWith(record, partiesAt(record, 'phonecall_activity_parties', callers)),
  });
}

function durationSent(seconds: number | undefined): Part {
  if (seconds === undefined) return { ok: true, value: {} };
  if (seconds % 60 !== 0) return invalid('durationSeconds', 'This CRM keeps the length of a call in whole minutes.');
  return { ok: true, value: { actualdurationminutes: seconds / 60 } };
}

/** The phone call columns to send for a create or an update of a call. The fields to clear are emptied first. */
export function callSent(changes: CallUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { direction } = changes;
  const plain = {
    ...entry('subject', changes.subject),
    ...entry('description', changes.body),
    ...entry('scheduledstart', changes.at),
    ...entry('directioncode', direction === undefined ? undefined : direction === 'outbound'),
    ...entry('phonenumber', changes.phone),
  };
  return joinParts([
    { ok: true, value: clearedSent(phonecallUnified, clear) },
    { ok: true, value: plain },
    durationSent(changes.durationSeconds),
    ownerSent(changes.ownerId),
    linksSent(changes.links, regarding('phonecall')),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
