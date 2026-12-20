// The task handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/tasks/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import type { ObjectCapabilities, Task, TaskCreate, TaskUpdate } from 'gimble';
import type { ObjectHandler } from 'gimble/connector';
import { readWrite, unreadable } from './features.js';
import { type Link, linkedRecords } from './links.js';
import { taskCreated, taskLinks, taskOf, taskProperties } from './map/task.js';
import { objectHandler } from './object.js';

export const tasks: ObjectHandler<Task, TaskCreate, TaskUpdate> = objectHandler<
  Task,
  TaskCreate,
  TaskUpdate,
  readonly Link[]
>({
  objectType: 'task',
  path: 'tasks',
  modifiedProperty: 'hs_lastmodifieddate',
  links: (ctx, ids) => linkedRecords(ctx, taskLinks, ids),
  read: taskOf,
  properties: taskProperties,
  created: taskCreated,
});

/**
 * What tasks support. A task links only to contacts, companies and deals, and only when it is created. Its due time is
 * required, and is a moment, never a date. Done is read from the status, so it is never empty.
 */
export const taskFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  dueKinds: ['instant'],
  maxLinks: { user: 0, lead: 0, pipeline: 0, task: 0, call: 0, meeting: 0, note: 0, email: 0 },
  fields: {
    subject: readWrite,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: readWrite,
    due: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
    done: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
    priority: readWrite,
    taskStatus: readWrite,
    completedAt: unreadable,
    links: { readable: true, writable: 'create_only', requiredOnCreate: true, clearable: false },
  },
};
