// How contacts become unified contacts and back, written from:
// reference/entities/contact (fullname is made from its parts; parentcustomerid is an account or a contact)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { Contact, type ContactUpdate, type JsonObject } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { tables } from '../tables.js';
import type { Row } from '../vendor/record.js';
import { baseOf, baseUnified, ownerSent } from './base.js';
import type { UnifiedFields } from './fields.js';
import { fieldLinkSent, type Relationship } from './links.js';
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
  linkedType,
  text,
  type View,
} from './record.js';
import { dateOf } from './time.js';

const points: Points = {
  noun: 'a contact',
  phones: { work: 'telephone1', mobile: 'mobilephone', home: 'telephone2', fax: 'fax' },
  addresses: { mailing: 'address1', other: 'address2' },
};
const companyLink = 'parentcustomerid_account';
const links: readonly Relationship[] = [{ column: 'parentcustomerid', table: 'account', name: companyLink }];

export const contactUnified: UnifiedFields = {
  ...baseUnified,
  contactid: 'id',
  fullname: 'name',
  firstname: 'firstName',
  lastname: 'lastName',
  jobtitle: 'title',
  parentcustomerid: 'companyId',
  birthdate: 'birthday',
  statecode: 'status',
  ...emailsUnified,
  ...pointsUnified(points),
};

/** The unified contact of a contact. A deactivated or merged contact is archived. */
export function contactOf(record: Row, view: View): Contact {
  const company = linkedType(record, 'parentcustomerid') === 'company';
  return Contact.parse({
    ...baseOf(record, view),
    name: text(record, 'fullname') ?? text(record, 'lastname') ?? record.id,
    ...entry('firstName', text(record, 'firstname')),
    ...entry('lastName', text(record, 'lastname')),
    ...entry('title', text(record, 'jobtitle')),
    ...entry('companyId', company ? linkedId(record, 'parentcustomerid') : undefined),
    ...entry('birthday', dateOf(text(record, 'birthdate'))),
    emails: emailsOf(record),
    phones: phonesOf(record, points),
    addresses: addressesOf(record, points),
    status: record['statecode'] === 1 ? 'archived' : 'active',
  });
}

/** The contact columns to send for a create or an update of a contact. The fields to clear are emptied first. */
export function contactSent(changes: ContactUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = {
    ...entry('firstname', changes.firstName),
    ...entry('lastname', changes.lastName),
    ...entry('jobtitle', changes.title),
    ...entry('birthdate', changes.birthday),
  };
  return joinParts([
    { ok: true, value: clearedSent(contactUnified, clear, links) },
    { ok: true, value: plain },
    fieldLinkSent('companyId', companyLink, { table: tables.company, id: changes.companyId }),
    ownerSent(changes.ownerId),
    emailsSent(changes.emails),
    phonesSent(changes.phones, points),
    addressesSent(changes.addresses, points),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
