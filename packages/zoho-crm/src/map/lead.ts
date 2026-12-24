// How Zoho CRM leads become unified leads and back, written from:
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/record/field.ts (the fields of Leads; the
// job title is Designation, and the address fields have no prefix)
// https://www.zoho.com/crm/developer/docs/api/v8/get-records.html (Converted__s, Converted_Date_Time,
// Converted_Account, Converted_Contact)
import { type JsonObject, Lead, type LeadUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Row } from '../vendor/record.js';
import { emailFields, emailsOf, emailsSent } from './contact.js';
import type { UnifiedFields } from './fields.js';
import { addressesOf, addressesSent, phonesOf, phonesSent, type Points, pointsUnified } from './points.js';
import { clearedSent, currencySent, customSent, entry, joinParts, readCustom, text, type View } from './record.js';
import { instantOf } from './time.js';
import { linkedId } from './values.js';

const points: Points = {
  noun: 'a lead',
  phones: { work: 'Phone', mobile: 'Mobile', fax: 'Fax' },
  addresses: { other: ['Street', 'City', 'State', 'Zip_Code', 'Country'] },
};

/** The fields a conversion sets. They are always read: the field list of an account may leave them out. */
const convertedFields = {
  Converted__s: 'converted',
  Converted_Date_Time: 'convertedAt',
  Converted_Contact: 'convertedContactId',
  Converted_Account: 'convertedCompanyId',
  Converted_Deal: 'convertedDealId',
} as const;
export const leadColumns = Object.keys(convertedFields);

export const leadUnified: UnifiedFields = {
  id: 'id',
  Created_Time: 'createdAt',
  Modified_Time: 'updatedAt',
  Full_Name: 'name',
  First_Name: 'firstName',
  Last_Name: 'lastName',
  Designation: 'title',
  Company: 'companyName',
  Website: 'website',
  Lead_Source: 'source',
  Lead_Status: 'leadStatus',
  Owner: 'ownerId',
  ...convertedFields,
  ...Object.fromEntries(emailFields.map((key) => [key, 'emails'])),
  ...pointsUnified(points),
};

const conversionOf = (record: Row) => ({
  converted: record['Converted__s'] === true,
  ...entry('convertedAt', instantOf(text(record, 'Converted_Date_Time'))),
  ...entry('convertedContactId', linkedId(record['Converted_Contact'])),
  ...entry('convertedCompanyId', linkedId(record['Converted_Account'])),
  ...entry('convertedDealId', linkedId(record['Converted_Deal'])),
});

/** The unified lead of a lead. */
export function leadOf(record: Row, view: View): Lead {
  return Lead.parse({
    id: record.id,
    ...entry('createdAt', instantOf(text(record, 'Created_Time'))),
    ...entry('updatedAt', instantOf(text(record, 'Modified_Time'))),
    customFields: readCustom(record, view),
    name: text(record, 'Full_Name') ?? text(record, 'Last_Name') ?? record.id,
    ...entry('firstName', text(record, 'First_Name')),
    ...entry('lastName', text(record, 'Last_Name')),
    ...entry('title', text(record, 'Designation')),
    ...entry('companyName', text(record, 'Company')),
    ...entry('website', text(record, 'Website')),
    ...entry('source', text(record, 'Lead_Source')),
    ...entry('leadStatus', text(record, 'Lead_Status')),
    ...entry('ownerId', linkedId(record['Owner'])),
    ...conversionOf(record),
    emails: emailsOf(record),
    phones: phonesOf(record, points.phones),
    addresses: addressesOf(record, points.addresses),
    status: 'active',
  });
}

/** The lead fields to send for a create or an update of a lead. The fields to clear are emptied first. */
export function leadSent(changes: LeadUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = {
    ...entry('First_Name', changes.firstName),
    ...entry('Last_Name', changes.lastName),
    ...entry('Designation', changes.title),
    ...entry('Company', changes.companyName),
    ...entry('Website', changes.website),
    ...entry('Lead_Source', changes.source),
    ...entry('Lead_Status', changes.leadStatus),
    ...entry('Owner', changes.ownerId === undefined ? undefined : { id: changes.ownerId }),
  };
  return joinParts([
    { ok: true, value: clearedSent(leadUnified, clear, view) },
    { ok: true, value: plain },
    emailsSent(changes.emails, view),
    phonesSent(changes.phones, points, view),
    addressesSent(changes.addresses, points, view),
    customSent(changes.customFields, view),
    currencySent(view, [], changes.customFields),
  ]);
}
