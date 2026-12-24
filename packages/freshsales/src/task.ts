// Tasks. Written from these sections of https://developers.freshworks.com/crm/api/:
// #tasks (title, due_date, owner_id and the target are mandatory)
// #list_all_task (the filters: open, due today, due tomorrow, overdue and completed)
import type { Task, TaskCreate, TaskUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, kept, maxLinks, readWrite, required, unreadable } from './features.js';
import { taskOf, taskSent } from './map/task.js';
import { byFilter } from './pages.js';
import { recordHandlers } from './records.js';

const { found: _, ...handlers } = recordHandlers<Task, TaskUpdate>({
  objectType: 'task',
  path: 'tasks',
  name: 'task',
  include: 'targetable',
  lister: byFilter(['open', 'completed']),
  needs: ['targetable'],
  read: taskOf,
  sent: taskSent,
  fields: false,
});

export const tasks = handlers satisfies ObjectHandler<Task, TaskCreate, TaskUpdate>;

export const taskFeatures: FeatureOf<'task'> = {
  ...common,
  deletion: 'permanent',
  searchFields: [],
  customFields: false,
  maxLinks,
  dueKinds: ['instant'],
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: required,
    due: required,
    done: kept,
    completedAt: unreadable,
    priority: unreadable,
    taskStatus: unreadable,
    links: required,
  },
};
