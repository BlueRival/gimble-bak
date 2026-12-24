// The note handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/notes/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import type { Note, NoteCreate, NoteUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { readWrite, unreadable } from './features.js';
import { type Link, linkedRecords } from './links.js';
import { noteCreated, noteLinks, noteOf, noteProperties } from './map/note.js';
import { objectHandler } from './object.js';
import { activityRelinks } from './relink.js';

export const notes: ObjectHandler<Note, NoteCreate, NoteUpdate> = objectHandler<
  Note,
  NoteCreate,
  NoteUpdate,
  readonly Link[]
>({
  objectType: 'note',
  path: 'notes',
  modifiedProperty: 'hs_lastmodifieddate',
  links: (ctx, ids) => linkedRecords(ctx, noteLinks, ids),
  read: noteOf,
  properties: noteProperties,
  created: noteCreated,
  relinks: activityRelinks(noteLinks),
});

/** What notes support. A note links only to contacts, companies, deals and leads. */
export const noteFeatures: FeatureOf<'note'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  maxLinks: { user: 0, pipeline: 0, task: 0, call: 0, meeting: 0, note: 0, email: 0 },
  fields: {
    subject: unreadable,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: readWrite,
    links: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
  },
};
