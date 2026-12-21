// Salesforce calls as unified calls. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_task.htm (a call is a Task with TaskSubtype Call, set on create and never updated; Status is
// required on create; ActivityDate is a date with no time), and page sforce_api_objects_taskstatus.htm (TaskStatus
// supports query, and lists the statuses with IsClosed, IsDefault and SortOrder)
import type { Call, CallCreate, CallUpdate, ObjectCapabilities } from 'gimble';
import { type CallContext, fail, type ObjectHandler, type Outcome } from 'gimble/connector';
import { deletedWindowDays, readWrite, unreadable } from './features.js';
import { callColumns, callFilter, callOf, callSent, type CallWrite } from './map/call.js';
import { statusFor } from './map/task.js';
import { queryEvery } from './query.js';
import { recordHandlers } from './records.js';
import { TaskStatus } from './vendor/status.js';

const handlers = recordHandlers<Call, CallWrite>({
  objectType: 'call',
  sobject: 'Task',
  read: callOf,
  sent: callSent,
  columns: callColumns,
  where: callFilter,
});

const statusQuery = 'SELECT ApiName, IsClosed, IsDefault FROM TaskStatus ORDER BY SortOrder';

/** The status a new call is saved with: a logged call has happened, so its task is closed. */
async function closedStatus(ctx: CallContext): Promise<Outcome<string>> {
  const what = 'task statuses';
  const statuses = await queryEvery(ctx, { operation: 'call.create', soql: statusQuery, what }, TaskStatus);
  if (!statuses.ok) return statuses;
  const status = statusFor(statuses.value, { done: true });
  if (status.ok) return status;
  return fail('rejected', 'This CRM account has no closed task status to save a call with. Add one, then try again.');
}

export const calls: ObjectHandler<Call, CallCreate, CallUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: async (ctx, input) => {
    const status = await closedStatus(ctx);
    return status.ok ? handlers.create(ctx, { ...input, closedStatus: status.value }) : status;
  },
  update: (ctx, id, edit) => handlers.update(ctx, id, { changes: edit.changes, clear: edit.options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
};

const kept = { ...readWrite, clearable: false };
const none = 0;

/**
 * What calls support. A call is a closed task of the call subtype. It links to one contact or lead, and one company or
 * deal. The CRM keeps the day of a call and no time of day, so every moment written falls on a whole UTC day. A call
 * keeps no phone number and no HTML body.
 */
export const callFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  timePrecision: 'day',
  maxLinks: { user: none, pipeline: none, task: none, call: none, meeting: none, note: none, email: none },
  fields: {
    subject: readWrite,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    at: { ...readWrite, requiredOnCreate: true },
    direction: readWrite,
    durationSeconds: readWrite,
    outcome: readWrite,
    phone: unreadable,
    links: { ...kept, requiredOnCreate: true },
  },
};
