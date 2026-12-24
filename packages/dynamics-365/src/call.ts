// Phone calls as unified calls. Written from:
// reference/entities/phonecall (subject is required)
// A completed phone call can no longer be changed, so a logged call is left open.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Call, CallCreate, CallUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, kept, maxLinks, readWrite, required, unreadable } from './features.js';
import { callOf, callSent } from './map/call.js';
import { editOf, recordHandlers } from './records.js';
import { partiesOf } from './vendor/party.js';

const handlers = recordHandlers<Call, CallUpdate>({
  objectType: 'call',
  read: callOf,
  sent: callSent,
  columns: ['actualstart'],
  expand: partiesOf('phonecall'),
});

export const calls = {
  list: handlers.list,
  get: handlers.get,
  create: handlers.create,
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
} satisfies ObjectHandler<Call, CallCreate, CallUpdate>;

export const callFeatures: FeatureOf<'call'> = {
  ...common,
  searchFields: [],
  customFields: true,
  maxLinks,
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    at: required,
    direction: kept,
    durationSeconds: readWrite,
    outcome: unreadable,
    phone: readWrite,
    links: kept,
  },
};
