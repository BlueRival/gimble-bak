// Annotations as unified notes. Written from:
// reference/entities/annotation
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Note, NoteCreate, NoteUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, createOnly, kept, maxLinks, readWrite, unreadable } from './features.js';
import { noteOf, noteSent } from './map/note.js';
import { editOf, recordHandlers } from './records.js';

const handlers = recordHandlers<Note, NoteUpdate>({
  objectType: 'note',
  read: noteOf,
  sent: noteSent,
  columns: ['subject', 'notetext', '_objectid_value', '_ownerid_value'],
  fields: false,
});

export const notes = {
  list: handlers.list,
  get: handlers.get,
  create: handlers.create,
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
} satisfies ObjectHandler<Note, NoteCreate, NoteUpdate>;

export const noteFeatures: FeatureOf<'note'> = {
  ...common,
  searchFields: [],
  customFields: false,
  maxLinks,
  fields: {
    subject: readWrite,
    body: kept,
    bodyHtml: unreadable,
    ownerId: kept,
    links: { ...createOnly, requiredOnCreate: true },
  },
};
