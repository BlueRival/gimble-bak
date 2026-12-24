// How leads become unified leads and back, written from:
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/lead (statecode 0 open, 1 qualified, 2
// disqualified; statuscode; parentcontactid, parentaccountid and
// qualifyingopportunityid)
// Whether qualifying a lead fills all three links is not stated. They are read on a qualified lead only.
import { type JsonObject, Lead, type LeadUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Row } from '../vendor/record.js';
import { baseOf, baseUnified, ownerSent } from './base.js';
import type { UnifiedFields } from './fields.js';
import {
  addressesOf,
  addressesSent,
  emailsOf,
  emailsSent,
  emailsUnified,
  phonesOf,
  phonesSent,
  type Points,
  pointsUnified,
} from './points.js';
import {
  clearedSent,
  currencySent,
  customSent,
  entry,
  joinParts,
  linkedId,
  optionAt,
  optionSent,
  text,
  type View,
} from './record.js';

const points: Points = {
  noun: 'a lead',
  phones: { work: 'telephone1', mobile: 'mobilephone', home: 'telephone2', fax: 'fax' },
  addresses: { mailing: 'address1', other: 'address2' },
};

export const leadUnified: UnifiedFields = {
  ...baseUnified,
  leadid: 'id',
  fullname: 'name',
  firstname: 'firstName',
  lastname: 'lastName',
  jobtitle: 'title',
  companyname: 'companyName',
  websiteurl: 'website',
  leadsourcecode: 'source',
  statuscode: 'leadStatus',
  statecode: 'status',
  parentcontactid: 'convertedContactId',
  parentaccountid: 'convertedCompanyId',
  qualifyingopportunityid: 'convertedDealId',
  ...emailsUnified,
  ...pointsUnified(points),
};

const qualified = 1;
const disqualified = 2;

function conversionOf(record: Row) {
  if (record['statecode'] !== qualified) return { converted: false };
  return {
    converted: true,
    ...entry('convertedContactId', linkedId(record, 'parentcontactid')),
    ...entry('convertedCompanyId', linkedId(record, 'parentaccountid')),
    ...entry('convertedDealId', linkedId(record, 'qualifyingopportunityid')),
  };
}

/** The unified lead of a lead. A disqualified lead is archived. */
export function leadOf(record: Row, view: View): Lead {
  return Lead.parse({
    ...baseOf(record, view),
    name: text(record, 'fullname') ?? text(record, 'lastname') ?? record.id,
    ...entry('firstName', text(record, 'firstname')),
    ...entry('lastName', text(record, 'lastname')),
    ...entry('title', text(record, 'jobtitle')),
    ...entry('companyName', text(record, 'companyname')),
    ...entry('website', text(record, 'websiteurl')),
    ...entry('source', optionAt(record, 'leadsourcecode')),
    ...entry('leadStatus', optionAt(record, 'statuscode')),
    ...conversionOf(record),
    emails: emailsOf(record),
    phones: phonesOf(record, points),
    addresses: addressesOf(record, points),
    status: record['statecode'] === disqualified ? 'archived' : 'active',
  });
}

/** The lead columns to send for a create or an update of a lead. The fields to clear are emptied first. */
export function leadSent(changes: LeadUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = {
    ...entry('firstname', changes.firstName),
    ...entry('lastname', changes.lastName),
    ...entry('jobtitle', changes.title),
    ...entry('companyname', changes.companyName),
    ...entry('websiteurl', changes.website),
  };
  return joinParts([
    { ok: true, value: clearedSent(leadUnified, clear) },
    { ok: true, value: plain },
    optionSent('source', 'leadsourcecode', changes.source),
    optionSent('leadStatus', 'statuscode', changes.leadStatus),
    ownerSent(changes.ownerId),
    emailsSent(changes.emails),
    phonesSent(changes.phones, points),
    addressesSent(changes.addresses, points),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
