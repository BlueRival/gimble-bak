// Zoho CRM tasks as unified tasks. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Subject is mandatory)
import type { TaskCreate, TaskUpdate } from '@gimble/server';
import { Task } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { deletedWindowDays, maxLinks, readOnly, readWrite, unreadable } from './features.js';
import { linkColumns } from './map/activity.js';
import { taskOf, taskSent, type TaskWrite } from './map/task.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Task, TaskWrite>({
  objectType: 'task',
  module: 'Tasks',
  read: taskOf,
  sent: taskSent,
  columns: linkColumns,
});

export const tasks = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: async (ctx, id, { changes, options }) => {
    const clear = options.clear ?? [];
    if (changes.done !== false || changes.taskStatus !== undefined) return handlers.update(ctx, id, { changes, clear });
    // The status of an open task says more than that it is open, so it is read first and kept.
    const current = await handlers.get(ctx, id, []);
    if (!current.ok) return current;
    const { taskStatus: kept } = current.value;
    return handlers.update(ctx, id, { changes: { ...changes, ...(kept === undefined ? {} : { kept }) }, clear });
  },
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
} satisfies ObjectHandler<Task, TaskCreate, TaskUpdate>;

const kept = { ...readWrite, clearable: false };

/** What tasks support. A task that is done has the status Completed, so `done` is written through `taskStatus`. */
export const taskFeatures: FeatureOf<'task'> = {
  modifiedSince: 'reliable',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  dueKinds: ['date'],
  maxLinks,
  fields: {
    subject: { ...kept, requiredOnCreate: true },
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    due: readWrite,
    done: { ...kept, writtenThrough: 'taskStatus' },
    completedAt: readOnly,
    priority: readWrite,
    taskStatus: kept,
    links: { ...kept, requiredOnCreate: true },
  },
};
