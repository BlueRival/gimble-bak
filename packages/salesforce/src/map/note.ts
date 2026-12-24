// How Salesforce notes become unified notes and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_note.htm (Title, required; Body; OwnerId, a user; ParentId, the record the note is on, set
// only on create; IsPrivate)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/ (the SOQL and SOSL Reference), page
// sforce_api_calls_soql_relationships_understanding.htm (Parent.Type: the object a polymorphic field points to)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { type JsonObject, Note, type NoteUpdate, type ObjectType, type RecordRef } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import type { SObject } from '../vendor/sobject.js';
import type { UnifiedFields } from './fields.js';
import {
  clearedSent,
  customSent,
  entry,
  invalid,
  joinParts,
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';

/** The unified fields that are one text field each and can be written, with the field. */
const textFields = { subject: 'Title', body: 'Body', ownerId: 'OwnerId' } as const;

export const noteUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  ...Object.fromEntries(Object.entries(textFields).map(([field, key]) => [key, field])),
  ParentId: 'links',
};

/** The fields a write may empty, by API name. */
const noteCleared: UnifiedFields = { Body: 'body' };

/** The objects a note can be on that have a unified type, with that type. */
const parentTypes: Readonly<Record<string, ObjectType>> = {
  Account: 'company',
  Contact: 'contact',
  Lead: 'lead',
  Opportunity: 'deal',
};

/** The columns to read for a note: its fields, and the kind of record it is on. */
export const noteColumns = (columns: readonly string[]): readonly string[] => [...columns, 'Parent.Type'];

const Parent = z.looseObject({ Parent: z.looseObject({ Type: z.string() }).nullish() });

/** The record a note is on, when it has a unified type. */
function linksOf(record: SObject): readonly { readonly objectType: ObjectType; readonly id: string }[] {
  const parent = Parent.safeParse(record);
  const type = parent.success ? parent.data.Parent?.Type : undefined;
  const objectType = type === undefined ? undefined : parentTypes[type];
  const id = text(record, 'ParentId');
  return id === undefined || objectType === undefined ? [] : [{ objectType, id }];
}

/** The unified note of a note row. A parent that has no unified type is left out. */
export function noteOf(record: SObject, view: View): Note {
  return Note.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    ...entry('subject', text(record, 'Title')),
    ...entry('body', text(record, 'Body')),
    ...entry('ownerId', text(record, 'OwnerId')),
    links: linksOf(record),
  });
}

const oneParent = 'A note is on exactly one company, contact, lead or deal.';

/** The parent of a new note. Links are given only on create. */
function parentSent(links: readonly RecordRef[] | undefined): Part {
  if (links === undefined) return { ok: true, value: {} };
  const [link, ...more] = links;
  const fits = link !== undefined && more.length === 0 && Object.values(parentTypes).includes(link.objectType);
  return fits ? { ok: true, value: { ParentId: link.id } } : invalid('links', oneParent);
}

function textsSent(changes: NoteUpdate): Part {
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  return { ok: true, value: Object.fromEntries(texts) };
}

/** The note fields to send for a create or an update. The fields to clear are emptied first. */
export function noteSent(changes: NoteUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(noteCleared, clear, view) },
    textsSent(changes),
    parentSent(changes.links),
    customSent(changes.customFields, view),
  ]);
}
