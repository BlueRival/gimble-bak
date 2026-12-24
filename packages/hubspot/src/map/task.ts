// How HubSpot tasks become unified tasks and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/tasks/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/understanding-the-crm (object type ids)
import { type Due, Task, type TaskUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Link, LinkSource } from '../links.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  type Created,
  customSent,
  entry,
  instant,
  invalid,
  joinSent,
  linksCreated,
  metaOf,
  type Sent,
  text,
  textSent,
  texts,
  type View,
} from './record.js';

const textProperties = { subject: 'hs_task_subject', body: 'hs_task_body', ownerId: 'hubspot_owner_id' } as const;

/** The task properties that back unified fields, by property name. */
export const taskUnified: UnifiedProperties = {
  ...Object.fromEntries(Object.entries(textProperties).map(([field, name]) => [name, field])),
  hs_timestamp: 'due',
  hs_task_status: 'taskStatus',
  hs_task_priority: 'priority',
  hs_createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

/** The objects a task links to: their object type ids, and the default type id of a task's association to them. */
const targets = [
  { objectType: 'contact', object: '0-1', typeId: 204 },
  { objectType: 'company', object: '0-2', typeId: 192 },
  { objectType: 'deal', object: '0-3', typeId: 216 },
  { objectType: 'lead', object: '0-136', typeId: 647, optional: true },
] as const;

/** Where the links of tasks are read from. */
export const taskLinks: LinkSource = {
  object: '0-27',
  operation: 'task.associations',
  targets,
  refusal: 'A task in this CRM links only to contacts, companies, deals and leads.',
};

const COMPLETED = 'COMPLETED';
const priorities = { low: 'LOW', normal: 'MEDIUM', high: 'HIGH' } as const;

function priorityOf(value: string | undefined) {
  return Object.entries(priorities).find(([, name]) => name === value)?.[0];
}

/** The unified task of a HubSpot task, with the records it links to. */
export function taskOf(record: VendorRecord, view: View, links: readonly Link[] = []): Task {
  const { properties } = record;
  const status = text(properties, 'hs_task_status');
  const at = instant(text(properties, 'hs_timestamp'));
  return Task.parse({
    ...metaOf(record, view),
    ...texts(properties, textProperties),
    ...entry('due', at === undefined ? undefined : { kind: 'instant', at }),
    done: status === COMPLETED,
    ...entry('taskStatus', status),
    ...entry('priority', priorityOf(text(properties, 'hs_task_priority'))),
    links,
  });
}

function dueSent(due: Due | undefined): Outcome<Sent> {
  if (due === undefined) return { ok: true, value: {} };
  if (due.kind === 'instant') return { ok: true, value: { hs_timestamp: due.at } };
  return invalid('due', 'This CRM keeps the moment a task is due, not a date. Send due as an instant.');
}

function statusSent({ done, taskStatus }: TaskUpdate): Outcome<Sent> {
  if (taskStatus === undefined) {
    return { ok: true, value: done === undefined ? {} : { hs_task_status: done ? COMPLETED : 'NOT_STARTED' } };
  }
  if (done !== undefined && done !== (taskStatus === COMPLETED)) {
    return invalid('taskStatus', `The status ${taskStatus} does not agree with done: ${String(done)}.`);
  }
  return { ok: true, value: { hs_task_status: taskStatus } };
}

/** The HubSpot properties to send for a create or an update of a task. Links are not properties. */
export function taskProperties(changes: TaskUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  const priority = changes.priority === undefined ? {} : { hs_task_priority: priorities[changes.priority] };
  return joinSent(taskUnified, clear, [
    { ok: true, value: { ...textSent(changes, textProperties), ...priority } },
    dueSent(changes.due),
    statusSent(changes),
    customSent(changes.customFields, view.settings),
  ]);
}

/** What the create of a task sends besides its fields: its links. */
export function taskCreated({ links = [] }: TaskUpdate): Outcome<Created<readonly Link[]>> {
  return linksCreated(links, taskLinks);
}
