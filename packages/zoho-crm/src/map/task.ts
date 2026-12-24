// How Zoho CRM tasks become unified tasks and back, written from:
// https://help.zoho.com/portal/en/community/topic/kaizen-36-tasks-api (Subject; Due_Date, a date; the values of Status
// and Priority)
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/record/field.ts (Closed_Time)
import { type FieldDefinition, type JsonObject, LocalDate, Task, type TaskUpdate } from '@gimble/server';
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
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';

export const taskUnified: UnifiedFields = {
  ...activityUnified,
  Subject: 'subject',
  Due_Date: 'due',
  Status: 'taskStatus',
  Priority: 'priority',
  Closed_Time: 'completedAt',
};

/** The one status of a finished task. */
const closed = 'Completed';
const priorities = { low: 'Low', normal: 'Normal', high: 'High' } as const;
const priorityOf = new Map([
  ['Lowest', 'low'],
  ['Low', 'low'],
  ['Normal', 'normal'],
  ['High', 'high'],
  ['Highest', 'high'],
]);

/** The unified task of a task. */
export function taskOf(record: Row, view: View): Task {
  const due = LocalDate.safeParse(text(record, 'Due_Date'));
  const status = text(record, 'Status');
  return Task.parse({
    ...baseOf(record),
    customFields: readCustom(record, view),
    ...entry('subject', text(record, 'Subject')),
    ...entry('due', due.success ? { kind: 'date', date: due.data } : undefined),
    done: status === closed,
    ...entry('completedAt', status === closed ? instantOf(text(record, 'Closed_Time')) : undefined),
    ...entry('priority', priorityOf.get(text(record, 'Priority') ?? '')),
    ...entry('taskStatus', status),
  });
}

const firstOpen = (definitions: readonly FieldDefinition[]) =>
  definitions
    .find(({ key }) => key === 'Status')
    ?.options?.find(({ key, active }) => active && key !== closed && key !== '-None-')?.key;

const disagrees = `The status ${closed} goes with a finished task, and every other status with an open one.`;

/** The status that carries `done`. `kept` is the status the task has, which stays when it already agrees. */
function statusSent({ done, taskStatus }: TaskUpdate, { definitions }: View, kept: string | undefined): Part {
  if (taskStatus !== undefined) {
    const agrees = done === undefined || (taskStatus === closed) === done;
    return agrees ? { ok: true, value: { Status: taskStatus } } : invalid('taskStatus', disagrees);
  }
  if (done === undefined) return { ok: true, value: {} };
  if (done) return { ok: true, value: { Status: closed } };
  if (kept !== undefined && kept !== closed) return { ok: true, value: {} };
  return { ok: true, value: entry('Status', firstOpen(definitions)) };
}

/** A write of a task, with the status it has when the write says that it is open. */
export type TaskWrite = TaskUpdate & { readonly kept?: string };

function dueSent(due: TaskUpdate['due']): Part {
  if (due === undefined) return { ok: true, value: {} };
  if (due.kind !== 'date') return invalid('due', 'This CRM keeps the due date of a task, no time. Send a date.');
  return { ok: true, value: { Due_Date: due.date } };
}

/** The task fields to send for a create or an update of a task. The fields to clear are emptied first. */
export function taskSent({ kept, ...changes }: TaskWrite, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { subject, priority } = changes;
  const plain = {
    ...entry('Subject', subject),
    ...baseSent(changes),
    ...entry('Priority', priority === undefined ? undefined : priorities[priority]),
  };
  return joinParts([
    { ok: true, value: clearedSent(taskUnified, clear, view) },
    { ok: true, value: plain },
    dueSent(changes.due),
    statusSent(changes, view, kept),
    linksSent(changes.links),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
