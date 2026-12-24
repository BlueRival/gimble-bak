// How annotations become unified notes and back, written from:
// reference/entities/annotation (subject, up to 500 characters; notetext; objectid, the record it is on)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { type JsonObject, Note, type NoteUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Row } from '../vendor/record.js';
import { linksOf, linksSent } from './activity.js';
import { baseOf, ownerSent } from './base.js';
import { entry, joinParts, text, type View } from './record.js';

/** The unified note of an annotation. */
export function noteOf(record: Row, view: View): Note {
  return Note.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'subject')),
    ...entry('body', text(record, 'notetext')),
    links: linksOf(record, 'objectid'),
  });
}

/** The annotation columns to send for a create or an update of a note. The fields to clear are emptied first. */
export function noteSent(changes: NoteUpdate, _view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = {
    ...(clear.includes('subject') ? { subject: null } : {}),
    ...entry('subject', changes.subject),
    ...entry('notetext', changes.body),
  };
  return joinParts([
    { ok: true, value: plain },
    ownerSent(changes.ownerId),
    linksSent(changes.links, (table) => `objectid_${table}`),
  ]);
}
