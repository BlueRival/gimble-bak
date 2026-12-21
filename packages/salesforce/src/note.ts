import type { Note, NoteCreate, NoteUpdate, ObjectCapabilities } from 'gimble';
import type { ObjectHandler } from 'gimble/connector';
import { deletedWindowDays, readWrite, unreadable } from './features.js';
import { noteColumns, noteOf, noteSent } from './map/note.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Note, NoteUpdate>({
  objectType: 'note',
  sobject: 'Note',
  read: noteOf,
  sent: noteSent,
  columns: noteColumns,
});

export const notes: ObjectHandler<Note, NoteCreate, NoteUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: (ctx, input) => handlers.create(ctx, input),
  update: (ctx, id, edit) => handlers.update(ctx, id, { changes: edit.changes, clear: edit.options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
};

const kept = { ...readWrite, clearable: false };
const none = 0;
const one = 1;

/**
 * What notes support. A note is on exactly one company, contact, lead or deal, given when it is created. It has a
 * title, which it needs, and keeps no HTML body.
 */
export const noteFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  maxLinks: {
    company: one,
    contact: one,
    lead: one,
    deal: one,
    user: none,
    pipeline: none,
    task: none,
    call: none,
    meeting: none,
    note: none,
    email: none,
  },
  fields: {
    subject: { ...kept, requiredOnCreate: true },
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    links: { readable: true, writable: 'create_only', requiredOnCreate: true, clearable: false },
  },
};
