// Tasks as unified tasks. Written from:
// reference/entities/task (subject is required)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Task, TaskCreate, TaskUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler, Outcome } from '@gimble/server/connector';
import { afterMaking } from './making.js';
import { common, kept, maxLinks, readOnly, readWrite, required, unreadable } from './features.js';
import { taskOf, taskSent } from './map/task.js';
import { editOf, recordHandlers } from './records.js';

const handlers = recordHandlers<Task, TaskUpdate>({
  objectType: 'task',
  read: taskOf,
  sent: taskSent,
  columns: ['statecode', 'actualend'],
});

export const tasks = {
  list: handlers.list,
  get: handlers.get,
  create: async (ctx, { done, taskStatus, ...open }): Promise<Outcome<Task>> => {
    const status = { done, ...(taskStatus === undefined ? {} : { taskStatus }) };
    if (!done && taskStatus === undefined) return handlers.create(ctx, open);
    const made = await handlers.insert(ctx, open);
    if (!made.ok) return made;
    const closed = await handlers.update(ctx, made.value, { changes: status, clear: [] });
    return afterMaking(closed, 'task', made.value);
  },
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
} satisfies ObjectHandler<Task, TaskCreate, TaskUpdate>;

/** What tasks support. The state of a task goes with its status, so `done` is written through `taskStatus`. */
export const taskFeatures: FeatureOf<'task'> = {
  ...common,
  searchFields: [],
  customFields: true,
  dueKinds: ['instant'],
  maxLinks,
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    due: readWrite,
    done: { ...kept, writtenThrough: 'taskStatus' },
    completedAt: readOnly,
    priority: kept,
    taskStatus: kept,
    links: kept,
  },
};
