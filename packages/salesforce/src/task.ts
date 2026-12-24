// Salesforce tasks as unified tasks. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_task.htm (Status is required and sets IsClosed; ActivityDate is a date; a task with
// TaskSubtype Call is a call; WhoId and WhatId can be created and updated), and page sforce_api_objects_taskstatus.htm
// (TaskStatus supports query, and lists the statuses with IsClosed, IsDefault and SortOrder)
import type { Task, TaskCreate, TaskUpdate } from '@gimble/server';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/server/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { statusFor, taskColumns, taskFilter, taskOf, taskSent } from './map/task.js';
import { queryEvery } from './query.js';
import { recordHandlers } from './records.js';
import { TaskStatus } from './vendor/status.js';

const handlers = recordHandlers<Task, TaskUpdate>({
  objectType: 'task',
  sobject: 'Task',
  read: taskOf,
  sent: taskSent,
  columns: taskColumns,
  where: taskFilter,
});

const statusQuery = 'SELECT ApiName, IsClosed, IsDefault FROM TaskStatus ORDER BY SortOrder';

/** The changes with done turned into the status that carries it. Changes that do not give done are kept. */
async function statused<Changes extends TaskUpdate>(
  ctx: CallContext,
  changes: Changes,
  operation: string,
): Promise<Outcome<Changes>> {
  const { done } = changes;
  if (done === undefined) return { ok: true, value: changes };
  const statuses = await queryEvery(ctx, { operation, soql: statusQuery, what: 'task statuses' }, TaskStatus);
  if (!statuses.ok) return statuses;
  const given = changes.taskStatus === undefined ? { done } : { done, taskStatus: changes.taskStatus };
  const status = statusFor(statuses.value, given);
  return status.ok ? { ok: true, value: { ...changes, taskStatus: status.value } } : status;
}

export const tasks: ObjectHandler<Task, TaskCreate, TaskUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: async (ctx, input) => {
    const given = await statused(ctx, input, 'task.create');
    return given.ok ? handlers.create(ctx, given.value) : given;
  },
  update: async (ctx, id, edit) => {
    const changes = await statused(ctx, edit.changes, 'task.update');
    if (!changes.ok) return changes;
    return handlers.update(ctx, id, { changes: changes.value, clear: edit.options.clear ?? [] });
  },
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
};

const kept = { ...readWrite, clearable: false };
const none = 0;

/**
 * What tasks support. A task links to one contact or lead, and one company or deal. Its due is a date. Done is read
 * from IsClosed, which the CRM sets from the status and which cannot be written, so done is written through
 * taskStatus: as the given status when it agrees with done, or else as the default status that does. A taskStatus
 * that disagrees with done is refused.
 */
export const taskFeatures: FeatureOf<'task'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  dueKinds: ['date'],
  maxLinks: { user: none, pipeline: none, task: none, call: none, meeting: none, note: none, email: none },
  fields: {
    subject: readWrite,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    due: readWrite,
    done: { ...kept, writtenThrough: 'taskStatus' },
    priority: kept,
    taskStatus: kept,
    completedAt: readOnly,
    links: { ...kept, requiredOnCreate: true },
  },
};
