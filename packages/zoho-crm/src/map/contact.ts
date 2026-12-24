// How Zoho CRM contacts become unified contacts and back, written from:
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/record/field.ts (the fields of Contacts)
// https://www.zoho.com/crm/developer/docs/api/v8/get-records.html (Full_Name is read only)
import { Contact, type ContactUpdate, EmailAddress, type JsonObject, LocalDate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Row } from '../vendor/record.js';
import type { UnifiedFields } from './fields.js';
import { addressesOf, addressesSent, partsOf, phonesOf, phonesSent, type Points, pointsUnified } from './points.js';
import {
  clearedSent,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  keptPart,
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';
import { linkedId } from './values.js';

const points: Points = {
  noun: 'a contact',
  phones: { work: 'Phone', mobile: 'Mobile', home: 'Home_Phone', other: 'Other_Phone', fax: 'Fax' },
  addresses: { mailing: partsOf('Mailing', 'Zip'), other: partsOf('Other', 'Zip') },
};

/** The fields that hold a contact's email addresses, the primary one first. */
export const emailFields = ['Email', 'Secondary_Email'] as const;

export const contactUnified: UnifiedFields = {
  id: 'id',
  Created_Time: 'createdAt',
  Modified_Time: 'updatedAt',
  Full_Name: 'name',
  First_Name: 'firstName',
  Last_Name: 'lastName',
  Title: 'title',
  Account_Name: 'companyId',
  Owner: 'ownerId',
  Date_of_Birth: 'birthday',
  ...Object.fromEntries(emailFields.map((key) => [key, 'emails'])),
  ...pointsUnified(points),
};

export function emailsOf(record: Row): readonly EmailAddress[] {
  return emailFields.flatMap((key) => {
    const parsed = EmailAddress.safeParse({ address: text(record, key), kind: 'other', primary: key === 'Email' });
    return parsed.success ? [parsed.data] : [];
  });
}

/** The unified contact of a contact. Contacts have no status, so every one is active. */
export function contactOf(record: Row, view: View): Contact {
  return Contact.parse({
    id: record.id,
    ...entry('createdAt', instantOf(text(record, 'Created_Time'))),
    ...entry('updatedAt', instantOf(text(record, 'Modified_Time'))),
    customFields: readCustom(record, view),
    name: text(record, 'Full_Name') ?? text(record, 'Last_Name') ?? record.id,
    ...entry('firstName', text(record, 'First_Name')),
    ...entry('lastName', text(record, 'Last_Name')),
    ...entry('title', text(record, 'Title')),
    ...entry('companyId', linkedId(record['Account_Name'])),
    ...entry('ownerId', linkedId(record['Owner'])),
    ...entry('birthday', LocalDate.safeParse(text(record, 'Date_of_Birth')).data),
    emails: emailsOf(record),
    phones: phonesOf(record, points.phones),
    addresses: addressesOf(record, points.addresses),
    status: 'active',
  });
}

/** The email fields to send: the primary address, then the other one. A field with no address is emptied. */
export function emailsSent(emails: ContactUpdate['emails'], view: View): Part {
  if (emails === undefined) return { ok: true, value: {} };
  const [first, second, ...rest] = emails.toSorted((a, b) => Number(b.primary) - Number(a.primary));
  if (rest.length > 0) return invalid('emails', 'This CRM keeps two email addresses on a person. Give at most two.');
  return keptPart('emails', { Email: first?.address ?? null, Secondary_Email: second?.address ?? null }, view);
}

/** The contact fields to send for a create or an update of a contact. The fields to clear are emptied first. */
export function contactSent(changes: ContactUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { companyId, ownerId } = changes;
  const plain = {
    ...entry('First_Name', changes.firstName),
    ...entry('Last_Name', changes.lastName),
    ...entry('Title', changes.title),
    ...entry('Date_of_Birth', changes.birthday),
    ...entry('Account_Name', companyId === undefined ? undefined : { id: companyId }),
    ...entry('Owner', ownerId === undefined ? undefined : { id: ownerId }),
  };
  return joinParts([
    { ok: true, value: clearedSent(contactUnified, clear, view) },
    { ok: true, value: plain },
    emailsSent(changes.emails, view),
    phonesSent(changes.phones, points, view),
    addressesSent(changes.addresses, points, view),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
