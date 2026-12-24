// How Salesforce leads become unified leads and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_lead.htm (Name is read only, made of the name parts; FirstName, LastName (required), Title,
// Company, Website, LeadSource, Status, Email, Phone, MobilePhone, Fax, Street, City, State, PostalCode, Country,
// CountryCode; OwnerId is polymorphic, with the relationship Owner; IsConverted, ConvertedDate, ConvertedAccountId,
// ConvertedContactId and ConvertedOpportunityId are set by a conversion only), and page sforce_api_objects_name.htm
// (the Type of an owner names the kind of record it is, such as a user or a queue)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/ (the SOQL and SOSL Reference), page
// sforce_api_calls_soql_relationships_and_polymorph_keys.htm (Owner.Type in a query, such as Owner.Type = 'User')
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { EmailAddress, FieldDefinition, type JsonObject, Lead, type LeadUpdate, type ObjectType } from '@gimble/server';
import { type Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import type { SObject } from '../vendor/sobject.js';
import type { UnifiedFields } from './fields.js';
import { addressesOf, addressesSent, phonesOf, phonesSent, type Points, pointsUnified } from './points.js';
import {
  clearedSent,
  currencySent,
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

/** The numbers and the one address of a lead, whose address fields have no prefix. */
const leadPoints: Points = {
  noun: 'a lead',
  phones: { work: 'Phone', mobile: 'MobilePhone', fax: 'Fax' },
  addresses: { other: '' },
};

/** The unified fields that are one text field each and can be written, with the field. */
const textFields = {
  firstName: 'FirstName',
  lastName: 'LastName',
  title: 'Title',
  companyName: 'Company',
  website: 'Website',
  source: 'LeadSource',
  leadStatus: 'Status',
  ownerId: 'OwnerId',
} as const;

/** The records a conversion made, which only a conversion sets. */
const convertedFields = {
  convertedCompanyId: 'ConvertedAccountId',
  convertedContactId: 'ConvertedContactId',
  convertedDealId: 'ConvertedOpportunityId',
} as const;

const fieldsOf = (fields: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(fields).map(([field, key]) => [key, field]));

export const leadUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  Name: 'name',
  ...fieldsOf(textFields),
  ...fieldsOf(convertedFields),
  IsConverted: 'converted',
  Email: 'emails',
  ...pointsUnified(leadPoints),
};

/** The key of the field that holds the queue a lead is assigned to. A lead has no field of this name. */
const queueKey = 'owner_queue';

/** The read-only field that holds the queue that owns a record, in place of `ownerId`. */
export const queueDefinition = (objectType: ObjectType): FieldDefinition =>
  FieldDefinition.parse({
    objectType,
    key: queueKey,
    label: 'Owner queue',
    type: 'text',
    custom: false,
    required: false,
    readOnly: true,
  });

/** The columns to read for a lead: the kind of its owner in place of the queue field, which is not a column. */
export const leadColumns = (columns: readonly string[]): readonly string[] => [
  ...columns.filter((column) => column !== queueKey),
  'Owner.Type',
];

const OwnerKind = z.looseObject({ Owner: z.looseObject({ Type: z.string() }) });

/** The lead, with an owner that is not a user moved from the owner field to the queue field. */
function queueOwned(record: SObject): SObject {
  const kind = OwnerKind.safeParse(record);
  if (!kind.success || kind.data.Owner.Type === 'User') return record;
  const { OwnerId: owner = null, ...rest } = record;
  return { ...rest, [queueKey]: owner };
}

function detailsOf(record: SObject) {
  const fields = { ...textFields, ...convertedFields };
  return Object.fromEntries(
    Object.entries(fields).flatMap(([field, key]) => {
      const value = text(record, key);
      return value === undefined ? [] : [[field, value] as const];
    }),
  );
}

/** The unified lead of a lead. Leads have no status, so every one is active. */
export function leadOf(given: SObject, view: View): Lead {
  const record = queueOwned(given);
  const email = EmailAddress.safeParse({ address: text(record, 'Email'), kind: 'other', primary: true });
  return Lead.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    name: text(record, 'Name') ?? record.Id,
    ...detailsOf(record),
    emails: email.success ? [email.data] : [],
    phones: phonesOf(record, leadPoints.phones),
    addresses: addressesOf(record, leadPoints.addresses),
    converted: Object.entries(record).some(([key, value]) => key === 'IsConverted' && value === true),
    status: 'active',
  });
}

function detailsSent(changes: LeadUpdate): Part {
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  return { ok: true, value: Object.fromEntries(texts) };
}

function emailSent(emails: LeadUpdate['emails']): Part {
  if (emails === undefined) return { ok: true, value: {} };
  const [first, ...rest] = emails;
  if (rest.length > 0) return invalid('emails', 'This CRM keeps one email address on a lead. Give at most one.');
  return { ok: true, value: { Email: first?.address ?? null } };
}

/** The lead fields to send for a create or an update of a lead. The fields to clear are emptied first. */
export function leadSent(changes: LeadUpdate, view: View, clear: readonly string[] = []): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(leadUnified, clear, view) },
    detailsSent(changes),
    emailSent(changes.emails),
    phonesSent(changes.phones, leadPoints, view),
    addressesSent(changes.addresses, leadPoints, view),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
