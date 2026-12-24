// What tasks, phone calls, appointments, emails and notes share, written from:
// webapi/reference/task, phonecall and appointment (regardingobjectid_account_task and
// regardingobjectid_contact_task: the relationship ends in both tables) and annotation (objectid_account)
// The pages show accounts and contacts. The names for leads and opportunities follow the same pattern (inferred).
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { ObjectType, RecordRef } from '@gimble/server';
import { tableOf, tables } from '../tables.js';
import type { Party } from '../vendor/party.js';
import type { Row } from '../vendor/record.js';
import { baseUnified } from './base.js';
import type { UnifiedFields } from './fields.js';
import { linkSent } from './links.js';
import { refOf } from './party.js';
import { invalid, linkedId, linkedType, type Part } from './record.js';

const linkable: ReadonlySet<ObjectType> = new Set(['company', 'contact', 'deal', 'lead']);

/** The record a column points to, when it is of a unified object an activity can be about. */
export function linksOf(record: Row, column: 'regardingobjectid' | 'objectid') {
  const [objectType, id] = [linkedType(record, column), linkedId(record, column)];
  return objectType === undefined || id === undefined || !linkable.has(objectType) ? [] : [{ objectType, id }];
}

/** The records an activity is about, and the contacts who take part in it, each once. */
export function linksWith(record: Row, parties: readonly Party[]) {
  const about = linksOf(record, 'regardingobjectid');
  const people = parties.flatMap((party) => {
    const ref = refOf(party);
    return ref?.objectType === 'contact' ? [ref] : [];
  });
  const every = [...about, ...people];
  return every.filter(({ id }, index) => every.findIndex((each) => each.id === id) === index);
}

/** Points an activity or a note to its one record. No link takes the record away. */
export function linksSent(links: readonly RecordRef[] | undefined, nameOf: (table: string) => string): Part {
  if (links === undefined) return { ok: true, value: {} };
  const [link, ...more] = links;
  if (link === undefined) return { ok: true, value: { [nameOf(tables.company.name)]: null } };
  const table = linkable.has(link.objectType) ? tableOf(link.objectType) : undefined;
  if (more.length > 0 || table === undefined) {
    return invalid('links', 'This is about one record. Send one company, contact, deal or lead.');
  }
  return linkSent('links', nameOf(table.name), { table, id: link.id });
}

/** The name of the relationship from an activity to the record it is about. */
export const regarding = (activity: string) => (table: string) => `regardingobjectid_${table}_${activity}`;

/** The columns every activity has. */
const activityUnified: UnifiedFields = {
  ...baseUnified,
  activityid: 'id',
  subject: 'subject',
  description: 'body',
  regardingobjectid: 'links',
};

export const taskUnified: UnifiedFields = {
  ...activityUnified,
  scheduledend: 'due',
  prioritycode: 'priority',
  statuscode: 'taskStatus',
  actualend: 'completedAt',
};
export const phonecallUnified: UnifiedFields = {
  ...activityUnified,
  scheduledstart: 'at',
  directioncode: 'direction',
  actualdurationminutes: 'durationSeconds',
  phonenumber: 'phone',
};
export const appointmentUnified: UnifiedFields = {
  ...activityUnified,
  scheduledstart: 'startAt',
  scheduledend: 'endAt',
  isalldayevent: 'allDay',
  location: 'location',
};
