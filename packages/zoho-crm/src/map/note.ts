// How Zoho CRM notes become unified notes and back, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-notes.html (Parent_Id with the id of the record and its module)
// https://www.zoho.com/crm/developer/docs/api/v8/create-notes.html (Note_Title, Note_Content, Parent_Id)
import { type JsonObject, Note, type NoteUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import type { Row } from '../vendor/record.js';
import { linkTo, modules } from './activity.js';
import { entry, invalid, text } from './record.js';
import { instantOf } from './time.js';
import { linkedId } from './values.js';

const Parent = z.looseObject({ id: z.string(), module: z.looseObject({ api_name: z.string() }) });

/** The unified note of a note. */
export function noteOf(record: Row): Note {
  const parent = Parent.safeParse(record['Parent_Id']).data;
  return Note.parse({
    id: record.id,
    ...entry('createdAt', instantOf(text(record, 'Created_Time'))),
    ...entry('updatedAt', instantOf(text(record, 'Modified_Time'))),
    customFields: {},
    ...entry('subject', text(record, 'Note_Title')),
    ...entry('body', text(record, 'Note_Content')),
    ...entry('ownerId', linkedId(record['Owner'])),
    links: linkTo(parent?.module.api_name, parent?.id),
  });
}

/** The note fields to send for a create or an update of a note. */
export function noteSent({ subject, body, links }: NoteUpdate, clear: readonly string[]): Outcome<JsonObject> {
  const [link, ...more] = links ?? [];
  if (more.length > 0) return invalid('links', 'A note is on one record. Send one link.');
  const module = link === undefined ? undefined : modules.get(link.objectType);
  const parent = module === undefined ? undefined : { module: { api_name: module }, id: link?.id ?? null };
  const value = {
    ...(clear.includes('subject') ? { Note_Title: null } : {}),
    ...entry('Note_Title', subject),
    ...entry('Note_Content', body),
    ...entry('Parent_Id', parent),
  };
  return { ok: true, value };
}
