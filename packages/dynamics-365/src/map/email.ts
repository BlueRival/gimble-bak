// How emails become unified emails, written from:
// reference/entities/email (description, the body; directioncode true is outgoing; senton; sender)
// activityparty-entity (2 is a to recipient, 3 a cc recipient)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { LoggedEmail } from '@gimble/server';
import type { Row } from '../vendor/record.js';
import { linksOf } from './activity.js';
import { baseOf } from './base.js';
import { partiesAt } from './party.js';
import { entry, text, type View } from './record.js';
import { instantOf } from './time.js';

const addressesOf = (record: Row, type: number) =>
  partiesAt(record, 'email_activity_parties', new Set([type])).flatMap(({ addressused: address }) =>
    address ? [address] : [],
  );

/** The unified email of an email. */
export function emailOf(record: Row, view: View): LoggedEmail {
  return LoggedEmail.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'subject')),
    ...entry('bodyHtml', text(record, 'description')),
    ...entry('at', instantOf(text(record, 'senton')) ?? instantOf(text(record, 'createdon'))),
    ...entry('direction', record['directioncode'] === false ? 'inbound' : 'outbound'),
    ...entry('from', text(record, 'sender')),
    to: addressesOf(record, 2),
    cc: addressesOf(record, 3),
    links: linksOf(record, 'regardingobjectid'),
  });
}
