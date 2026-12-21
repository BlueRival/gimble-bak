import type { LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate, ObjectCapabilities } from 'gimble';
import type { ObjectHandler } from 'gimble/connector';
import { deletedWindowDays, unreadable } from './features.js';
import { draftStatus, emailChanged, emailColumns, emailOf, emailSent } from './map/email.js';
import { recordHandlers } from './records.js';

const kind = {
  objectType: 'email',
  sobject: 'EmailMessage',
  read: emailOf,
  sent: emailSent,
  columns: emailColumns,
  where: `Status != '${draftStatus}'`,
} as const;
const handlers = recordHandlers<LoggedEmail, LoggedEmailUpdate>(kind);
/** An update sends other fields than a create: the vendor lets an update of a sent email change only custom fields. */
const changing = recordHandlers<LoggedEmail, LoggedEmailUpdate>({ ...kind, sent: emailChanged });

/** Emails. An update changes custom fields only; core lists it when the org has a custom field that can be written. */
export const emails: ObjectHandler<LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: (ctx, input) => handlers.create(ctx, input),
  update: (ctx, id, edit) => changing.update(ctx, id, { changes: edit.changes, clear: [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
};

const createOnly = { readable: true, writable: 'create_only', requiredOnCreate: false, clearable: false } as const;
const none = 0;
const one = 1;

/**
 * What emails support. An email is about one company or deal, given when it is logged. Its recipients are not read
 * or written, and it has no owner.
 */
export const emailFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  maxLinks: {
    company: one,
    deal: one,
    contact: none,
    lead: none,
    user: none,
    pipeline: none,
    task: none,
    call: none,
    meeting: none,
    note: none,
    email: none,
  },
  fields: {
    subject: createOnly,
    body: createOnly,
    bodyHtml: createOnly,
    ownerId: unreadable,
    at: { ...createOnly, requiredOnCreate: true },
    direction: createOnly,
    from: createOnly,
    to: unreadable,
    cc: unreadable,
    links: { ...createOnly, requiredOnCreate: true },
  },
};
