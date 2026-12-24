// How Salesforce emails become unified emails and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_emailmessage.htm (Subject; TextBody; HtmlBody; FromAddress; MessageDate; Incoming, true
// when the email was received; RelatedToId, the record the email is about; Status, where 3 is Sent, the only value
// for an email outside a case, and 5 is Draft; ToAddress and CcAddress, whose separator is not stated; update(),
// which on an email that is not a draft changes only IsExternallyVisible and custom fields)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/ (the SOQL and SOSL Reference), page
// sforce_api_calls_soql_relationships_understanding.htm (RelatedTo.Type: the object a polymorphic field points to)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { type JsonObject, LoggedEmail, type LoggedEmailUpdate, type ObjectType, type RecordRef } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import type { SObject } from '../vendor/sobject.js';
import type { UnifiedFields } from './fields.js';
import { customSent, entry, invalid, joinParts, type Part, readCustom, text, type View } from './record.js';
import { instantOf } from './time.js';

/** The unified fields that are one text field each, with the field. */
const textFields = { subject: 'Subject', body: 'TextBody', bodyHtml: 'HtmlBody', from: 'FromAddress' } as const;

export const emailUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  ...Object.fromEntries(Object.entries(textFields).map(([field, key]) => [key, field])),
  MessageDate: 'at',
  Incoming: 'direction',
  RelatedToId: 'links',
};

/** The status of an email the vendor sent or received, and of a draft. */
export const sentStatus = '3';
export const draftStatus = '5';

/** The records an email can be about that have a unified type, with that type. */
const relatedTypes: Readonly<Record<string, ObjectType>> = { Account: 'company', Opportunity: 'deal' };

/** The columns to read for an email: its fields, and the kind of record it is about. */
export const emailColumns = (columns: readonly string[]): readonly string[] => [...columns, 'RelatedTo.Type'];

const Related = z.looseObject({ RelatedTo: z.looseObject({ Type: z.string() }).nullish() });
const Incoming = z.looseObject({ Incoming: z.boolean() });

/** The record an email is about, when it has a unified type. */
function linksOf(record: SObject): readonly { readonly objectType: ObjectType; readonly id: string }[] {
  const related = Related.safeParse(record);
  const type = related.success ? related.data.RelatedTo?.Type : undefined;
  const objectType = type === undefined ? undefined : relatedTypes[type];
  const id = text(record, 'RelatedToId');
  return id === undefined || objectType === undefined ? [] : [{ objectType, id }];
}

function directionOf(record: SObject): 'inbound' | 'outbound' | undefined {
  const incoming = Incoming.safeParse(record);
  if (!incoming.success) return undefined;
  return incoming.data.Incoming ? 'inbound' : 'outbound';
}

/** The unified email of an email row. Recipients are not read, and a record with no unified type is left out. */
export function emailOf(record: SObject, view: View): LoggedEmail {
  const texts = Object.entries(textFields).map(([field, key]) => entry(field, text(record, key)));
  return LoggedEmail.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    ...Object.assign({}, ...texts),
    at: instantOf(text(record, 'MessageDate') ?? text(record, 'CreatedDate')),
    ...entry('direction', directionOf(record)),
    to: [],
    cc: [],
    links: linksOf(record),
  });
}

const oneRecord = 'An email is about exactly one company or deal.';

/** The record a new email is about. Links are given only on create. */
function relatedSent(links: readonly RecordRef[] | undefined): Part {
  if (links === undefined) return { ok: true, value: {} };
  const [link, ...more] = links;
  const fits = link !== undefined && more.length === 0 && Object.values(relatedTypes).includes(link.objectType);
  return fits ? { ok: true, value: { RelatedToId: link.id } } : invalid('links', oneRecord);
}

function detailsSent({ at, direction, ...changes }: LoggedEmailUpdate): Part {
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  const timing = {
    ...entry('MessageDate', at),
    ...entry('Incoming', direction === undefined ? undefined : direction === 'inbound'),
  };
  return { ok: true, value: { ...Object.fromEntries(texts), ...timing } };
}

/**
 * The email fields to send for a new email. It is sent with the status Sent, the one the vendor allows for an email
 * outside a case, whatever status the caller gives. Nothing is cleared: no unified field of an email can be emptied.
 */
export function emailSent(changes: LoggedEmailUpdate, view: View): Outcome<JsonObject> {
  return joinParts([
    detailsSent(changes),
    relatedSent(changes.links),
    customSent(changes.customFields, view),
    { ok: true, value: { Status: sentStatus } },
  ]);
}

/** The email fields to send for an update: the custom fields only, the one kind of field a sent email lets change. */
export function emailChanged(changes: LoggedEmailUpdate, view: View): Outcome<JsonObject> {
  return customSent(changes.customFields, view);
}
