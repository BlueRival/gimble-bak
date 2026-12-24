// How HubSpot notes become unified notes and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/notes/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/understanding-the-crm (object type ids)
import { Note, type NoteUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Link, LinkSource } from '../links.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  type Created,
  customSent,
  joinSent,
  linksCreated,
  metaOf,
  type Sent,
  textSent,
  texts,
  type View,
} from './record.js';

const textProperties = { body: 'hs_note_body', ownerId: 'hubspot_owner_id' } as const;

/** The note properties that back unified fields, by property name. */
export const noteUnified: UnifiedProperties = {
  ...Object.fromEntries(Object.entries(textProperties).map(([field, name]) => [name, field])),
  hs_createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

/** The objects a note links to: their object type ids, and the default type id of a note's association to them. */
const targets = [
  { objectType: 'contact', object: '0-1', typeId: 202 },
  { objectType: 'company', object: '0-2', typeId: 190 },
  { objectType: 'deal', object: '0-3', typeId: 214 },
  { objectType: 'lead', object: '0-136', typeId: 855, optional: true },
] as const;

/** Where the links of notes are read from. */
export const noteLinks: LinkSource = { object: '0-46', operation: 'note.associations', targets };

/** The unified note of a HubSpot note, with the records it links to. */
export function noteOf(record: VendorRecord, view: View, links: readonly Link[] = []): Note {
  return Note.parse({ ...metaOf(record, view), ...texts(record.properties, textProperties), links });
}

/** The HubSpot properties to send for a create or an update of a note. Links are not properties. */
export function noteProperties(changes: NoteUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  return joinSent(noteUnified, clear, [
    { ok: true, value: textSent(changes, textProperties) },
    customSent(changes.customFields, view.settings),
  ]);
}

const unlinkable = 'A note in this CRM links only to contacts, companies, deals and leads.';

/** What the create of a note sends besides its fields: the time it happened (now) and its links. */
export function noteCreated({ links = [] }: NoteUpdate, now: number): Outcome<Created<readonly Link[]>> {
  const linked = linksCreated(links, targets, unlinkable);
  if (!linked.ok) return linked;
  return { ok: true, value: { ...linked.value, properties: { hs_timestamp: new Date(now).toISOString() } } };
}
