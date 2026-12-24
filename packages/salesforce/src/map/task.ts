// How Salesforce tasks become unified tasks and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_task.htm (Subject; Description; ActivityDate, the due date; Status, required, and IsClosed,
// set by the status only; Priority, required; CompletedDateTime, read only; WhoId, a contact or a lead; WhatId, a
// record such as an account or an opportunity; OwnerId, a user or a queue; TaskSubtype, which marks a call)
// and page sforce_api_objects_taskstatus.htm (IsClosed and IsDefault of each status)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/ (the SOQL and SOSL Reference), page
// sforce_api_calls_soql_relationships_understanding.htm (Who.Type, What.Type and Owner.Type: the object a
// polymorphic field points to)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { type JsonObject, LocalDate, Task, type TaskUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { SObject } from '../vendor/sobject.js';
import type { TaskStatus } from '../vendor/status.js';
import { activityColumns, linksOf, linksSent, ownerOf } from './activity.js';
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
import { instantOf } from './time.js';

/** The unified fields that are one text field each and can be written, with the field. */
const textFields = { subject: 'Subject', body: 'Description', ownerId: 'OwnerId', taskStatus: 'Status' } as const;

export const taskUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  ...Object.fromEntries(Object.entries(textFields).map(([field, key]) => [key, field])),
  ActivityDate: 'due',
  IsClosed: 'done',
  Priority: 'priority',
  CompletedDateTime: 'completedAt',
  WhoId: 'links',
  WhatId: 'links',
};

/** The tasks that are tasks: a call is a task row too, and is read as a call. */
export const taskFilter = "(TaskSubtype = null OR TaskSubtype != 'Call')";

/** The columns to read for a task. */
export const taskColumns = activityColumns;

const priorities = { low: 'Low', normal: 'Normal', high: 'High' } as const;

function priorityOf(record: SObject) {
  return Object.entries(priorities).find(([, value]) => value === text(record, 'Priority'))?.[0];
}

function detailsOf(record: SObject) {
  const due = LocalDate.safeParse(text(record, 'ActivityDate'));
  return {
    ...entry('subject', text(record, 'Subject')),
    ...entry('body', text(record, 'Description')),
    ...entry('ownerId', ownerOf(record)),
    ...entry('due', due.success ? { kind: 'date', date: due.data } : undefined),
    ...entry('priority', priorityOf(record)),
    ...entry('taskStatus', text(record, 'Status')),
    ...entry('completedAt', instantOf(text(record, 'CompletedDateTime'))),
  };
}

/** The unified task of a task. A link to a record that has no unified type is left out. */
export function taskOf(record: SObject, view: View): Task {
  return Task.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    ...detailsOf(record),
    links: linksOf(record),
    done: Object.entries(record).some(([key, value]) => key === 'IsClosed' && value === true),
  });
}

function detailsSent(changes: TaskUpdate): Part {
  const { due, priority } = changes;
  if (due !== undefined && due.kind !== 'date')
    return invalid('due', 'This CRM keeps the due date of a task, no time.');
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  const value = {
    ...Object.fromEntries(texts),
    ...entry('ActivityDate', due?.date),
    ...entry('Priority', priority === undefined ? undefined : priorities[priority]),
  };
  return { ok: true, value };
}

/**
 * The task fields to send for a create or an update of a task. Done is not sent: the status carries it, so the
 * caller turns done into a status first. The fields to clear are emptied first.
 */
export function taskSent(changes: TaskUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(taskUnified, clear, view) },
    detailsSent(changes),
    linksSent(changes.links),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}

const disagrees =
  'This status does not agree with done: give a closed status for a done task and an open one for an open task.';

/** The status that is picked for a task that is done, or not, when no status is given. */
function pickedStatus(statuses: readonly TaskStatus[], done: boolean): Outcome<string> {
  const fitting = statuses.filter(({ IsClosed }) => IsClosed === done);
  const picked = fitting.find(({ IsDefault }) => IsDefault) ?? fitting[0];
  if (picked !== undefined) return { ok: true, value: picked.ApiName };
  return invalid('done', `This CRM account has no ${done ? 'closed' : 'open'} task status to give the task.`);
}

/**
 * The status to send for a task that is done, or not: the one given when it agrees with done, or else the default
 * status that agrees, or else the first. A status the account does not have is sent as given, for the CRM to refuse.
 */
export function statusFor(
  statuses: readonly TaskStatus[],
  { done, taskStatus }: { readonly done: boolean; readonly taskStatus?: string },
): Outcome<string> {
  if (taskStatus === undefined) return pickedStatus(statuses, done);
  const known = statuses.find(({ ApiName }) => ApiName === taskStatus);
  if (known !== undefined && known.IsClosed !== done) return invalid('taskStatus', disagrees);
  return { ok: true, value: taskStatus };
}
