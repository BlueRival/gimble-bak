// How Salesforce contacts become unified contacts and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_contact.htm (Name is read only, made of the name parts; FirstName, LastName (required),
// Title, AccountId (the parent account), OwnerId, Birthdate, Email, Phone, MobilePhone, HomePhone, OtherPhone, Fax,
// MailingAddress, OtherAddress)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { Contact, type ContactUpdate, EmailAddress, type JsonObject, LocalDate } from '@gimble/server';
import { type Outcome } from '@gimble/server/connector';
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

/** The numbers and addresses of a contact. */
const contactPoints: Points = {
  noun: 'a contact',
  phones: { work: 'Phone', mobile: 'MobilePhone', home: 'HomePhone', other: 'OtherPhone', fax: 'Fax' },
  addresses: { mailing: 'Mailing', other: 'Other' },
};

/** The unified fields that are one text field each, with the field. */
const textFields = {
  firstName: 'FirstName',
  lastName: 'LastName',
  title: 'Title',
  companyId: 'AccountId',
  ownerId: 'OwnerId',
  birthday: 'Birthdate',
} as const;

export const contactUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  Name: 'name',
  ...Object.fromEntries(Object.entries(textFields).map(([field, key]) => [key, field])),
  Email: 'emails',
  ...pointsUnified(contactPoints),
};

function detailsOf(record: SObject) {
  const birthday = LocalDate.safeParse(text(record, 'Birthdate'));
  return Object.fromEntries([
    ...Object.entries(textFields).flatMap(([field, key]) => {
      const value = text(record, key);
      return value === undefined || field === 'birthday' ? [] : [[field, value] as const];
    }),
    ...(birthday.success ? [['birthday', birthday.data] as const] : []),
  ]);
}

/** The unified contact of a contact. Contacts have no status, so every one is active. */
export function contactOf(record: SObject, view: View): Contact {
  const email = EmailAddress.safeParse({ address: text(record, 'Email'), kind: 'other', primary: true });
  return Contact.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    name: text(record, 'Name') ?? record.Id,
    ...detailsOf(record),
    emails: email.success ? [email.data] : [],
    phones: phonesOf(record, contactPoints.phones),
    addresses: addressesOf(record, contactPoints.addresses),
    status: 'active',
  });
}

function detailsSent(changes: ContactUpdate): Part {
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  return { ok: true, value: Object.fromEntries(texts) };
}

function emailSent(emails: ContactUpdate['emails']): Part {
  if (emails === undefined) return { ok: true, value: {} };
  const [first, ...rest] = emails;
  if (rest.length > 0) return invalid('emails', 'This CRM keeps one email address on a contact. Give at most one.');
  return { ok: true, value: { Email: first?.address ?? null } };
}

/** The contact fields to send for a create or an update of a contact. The fields to clear are emptied first. */
export function contactSent(changes: ContactUpdate, view: View, clear: readonly string[] = []): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(contactUnified, clear, view) },
    detailsSent(changes),
    emailSent(changes.emails),
    phonesSent(changes.phones, contactPoints, view),
    addressesSent(changes.addresses, contactPoints, view),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
