// How HubSpot emails become unified logged emails and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/emails/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/understanding-the-crm (object type ids)
import { LoggedEmail, type LoggedEmailUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Link, LinkSource } from '../links.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  type Created,
  customSent,
  entry,
  instant,
  joinSent,
  linksCreated,
  metaOf,
  type Sent,
  text,
  textSent,
  texts,
  type View,
} from './record.js';

const textProperties = {
  subject: 'hs_email_subject',
  body: 'hs_email_text',
  bodyHtml: 'hs_email_html',
  ownerId: 'hubspot_owner_id',
} as const;

/** A reply is inbound and an email sent from or logged to the CRM is outbound; a forwarded email has no direction. */
const directions = { inbound: 'INCOMING_EMAIL', outbound: 'EMAIL' } as const;

/**
 * The email properties that back unified fields, by property name. The headers are written for the sender and the
 * recipients, and HubSpot fills its read-only sender and recipient properties from them. They are named here as the
 * sender's, because the sender is the one field also read from a read-only property, and a field backed only by
 * read-only properties cannot be written. The recipients are not read, so HubSpot's recipient property is a custom
 * field.
 */
export const emailUnified: UnifiedProperties = {
  ...Object.fromEntries(Object.entries(textProperties).map(([field, name]) => [name, field])),
  hs_timestamp: 'at',
  hs_email_direction: 'direction',
  hs_email_from_email: 'from',
  hs_email_headers: 'from',
  hs_createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

/** The objects an email links to: their object type ids, and the default type id of the association to them. */
const targets = [
  { objectType: 'contact', object: '0-1', typeId: 198 },
  { objectType: 'company', object: '0-2', typeId: 186 },
  { objectType: 'deal', object: '0-3', typeId: 210 },
] as const;

/** Where the links of emails are read from. */
export const emailLinks: LinkSource = {
  object: '0-49',
  operation: 'email.associations',
  targets,
  refusal: 'An email in this CRM links only to contacts, companies and deals.',
};

function directionOf(value: string | undefined) {
  return Object.entries(directions).find(([, name]) => name === value)?.[0];
}

/**
 * The unified logged email of a HubSpot email, with the records it links to. The recipients are not read: how HubSpot
 * lists several of them is not documented, and it keeps no copied recipients apart from the headers.
 */
export function emailOf(record: VendorRecord, view: View, links: readonly Link[] = []): LoggedEmail {
  const { properties } = record;
  return LoggedEmail.parse({
    ...metaOf(record, view),
    ...texts(properties, textProperties),
    ...entry('at', instant(text(properties, 'hs_timestamp'))),
    ...entry('direction', directionOf(text(properties, 'hs_email_direction'))),
    ...entry('from', text(properties, 'hs_email_from_email')),
    to: [],
    cc: [],
    links,
  });
}

const addresses = (list: readonly string[] = []) => list.map((email) => ({ email }));

/** The sender and recipients, as the one headers value HubSpot takes them in, when any of them is given. */
function headersSent({ from, to, cc }: LoggedEmailUpdate): Sent {
  if (from === undefined && to === undefined && cc === undefined) return {};
  const sender = from === undefined ? {} : { from: { email: from } };
  return { hs_email_headers: JSON.stringify({ ...sender, to: addresses(to), cc: addresses(cc), bcc: [] }) };
}

function detailsSent({ at, direction }: LoggedEmailUpdate): Sent {
  return {
    ...entry('hs_timestamp', at),
    ...entry('hs_email_direction', direction === undefined ? undefined : directions[direction]),
  };
}

/** The HubSpot properties to send for a create or an update of an email. Links are not properties. */
export function emailProperties(changes: LoggedEmailUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  return joinSent(emailUnified, clear, [
    { ok: true, value: { ...textSent(changes, textProperties), ...detailsSent(changes), ...headersSent(changes) } },
    customSent(changes.customFields, view.settings),
  ]);
}

/** What the create of an email sends besides its fields: its links. */
export function emailCreated({ links = [] }: LoggedEmailUpdate): Outcome<Created<readonly Link[]>> {
  return linksCreated(links, emailLinks);
}
