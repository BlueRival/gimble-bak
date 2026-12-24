// How tasks become unified tasks and back, written from:
// reference/entities/task (scheduledend, the due date; prioritycode 0 low, 1 normal, 2 high; statecode 0 open,
// 1 completed, 2 canceled, with statuscode 5 completed and 6 canceled; actualend)
// webapi/update-delete-table-rows (statuscode goes with statecode)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { type JsonObject, Task, type TaskUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Row } from '../vendor/record.js';
import { linksOf, linksSent, regarding, taskUnified } from './activity.js';
import { baseOf, ownerSent } from './base.js';
import {
  clearedSent,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  numberAt,
  optionAt,
  optionSent,
  type Part,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';

const completed = { statecode: 1, statuscode: 5 } as const;
const canceled = { statecode: 2, statuscode: 6 } as const;
const reopened = { statecode: 0, statuscode: 2 } as const;
const priorities = ['low', 'normal', 'high'] as const;

/** The unified task of a task. */
export function taskOf(record: Row, view: View): Task {
  const due = instantOf(text(record, 'scheduledend'));
  const done = record['statecode'] === completed.statecode;
  return Task.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'subject')),
    ...entry('body', text(record, 'description')),
    ...entry('due', due === undefined ? undefined : { kind: 'instant', at: due }),
    done,
    ...entry('completedAt', done ? instantOf(text(record, 'actualend')) : undefined),
    ...entry('priority', priorities[numberAt(record, 'prioritycode') ?? -1]),
    ...entry('taskStatus', optionAt(record, 'statuscode')),
    links: linksOf(record, 'regardingobjectid'),
  });
}

/** The state that goes with a status. Every status of its own that an organization adds is taken as an open one. */
function stateOf(status: string): number {
  const ended = [completed, canceled].find(({ statuscode }) => String(statuscode) === status);
  return ended?.statecode ?? reopened.statecode;
}

function statusSent({ done, taskStatus }: TaskUpdate): Part {
  if (taskStatus !== undefined) {
    const statecode = stateOf(taskStatus);
    if (done !== undefined && done !== (statecode === completed.statecode)) {
      return invalid('taskStatus', 'The status Completed goes with a finished task, and every other with an open one.');
    }
    return joinParts([{ ok: true, value: { statecode } }, optionSent('taskStatus', 'statuscode', taskStatus)]);
  }
  if (done === undefined) return { ok: true, value: {} };
  return { ok: true, value: done ? completed : reopened };
}

function dueSent(due: TaskUpdate['due']): Part {
  if (due === undefined) return { ok: true, value: {} };
  if (due.kind !== 'instant') return invalid('due', 'This CRM keeps the due date of a task with a time. Send both.');
  return { ok: true, value: { scheduledend: due.at } };
}

/** The task columns to send for a create or an update of a task. The fields to clear are emptied first. */
export function taskSent(changes: TaskUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { priority } = changes;
  const plain = {
    ...entry('subject', changes.subject),
    ...entry('description', changes.body),
    ...entry('prioritycode', priority === undefined ? undefined : priorities.indexOf(priority)),
  };
  return joinParts([
    { ok: true, value: clearedSent(taskUnified, clear) },
    { ok: true, value: plain },
    dueSent(changes.due),
    statusSent(changes),
    ownerSent(changes.ownerId),
    linksSent(changes.links, regarding('task')),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
