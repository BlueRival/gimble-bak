// Zoho CRM calls as unified calls. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Subject, Call_Type and Call_Start_Time are
// mandatory, and so is Call_Duration for a call in the past)
// https://help.zoho.com/portal/en/community/topic/kaizen-38-calls-api (Call_Type cannot be updated)
import type { Call, CallCreate, CallUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { deletedWindowDays, maxLinks, readWrite, unreadable } from './features.js';
import { linkColumns } from './map/activity.js';
import { callColumns, callOf, callSent } from './map/call.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Call, CallUpdate>({
  objectType: 'call',
  module: 'Calls',
  read: callOf,
  sent: callSent,
  columns: [...linkColumns, ...callColumns],
});

export const calls = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
} satisfies ObjectHandler<Call, CallCreate, CallUpdate>;

const kept = { ...readWrite, clearable: false };
const required = { ...kept, requiredOnCreate: true };

export const callFeatures: FeatureOf<'call'> = {
  modifiedSince: 'reliable',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  maxLinks,
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    at: required,
    direction: { ...required, writable: 'create_only' },
    durationSeconds: kept,
    outcome: readWrite,
    phone: unreadable,
    links: required,
  },
};
