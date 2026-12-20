// How HubSpot contact records become unified contacts and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide
import { Contact, type ContactUpdate, EmailAddress, PhoneNumber } from 'gimble';
import type { Outcome } from 'gimble/connector';
import type { Linked } from '../links.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  addressOf,
  addressSent,
  customSent,
  invalid,
  joinSent,
  metaOf,
  type Properties,
  type Sent,
  text,
  textSent,
  texts,
  type View,
} from './record.js';

/** The parts of the one address HubSpot keeps on a contact, by unified address field. */
const addressProperties = {
  line1: 'address',
  city: 'city',
  region: 'state',
  postalCode: 'zip',
  country: 'country',
} as const;

/** The property behind each kind of phone number HubSpot keeps on a contact. The first is the primary one. */
const phoneProperties = { work: 'phone', mobile: 'mobilephone', fax: 'fax' } as const;

const textProperties = {
  firstName: 'firstname',
  lastName: 'lastname',
  title: 'jobtitle',
  ownerId: 'hubspot_owner_id',
} as const;

/** The contact properties that back unified fields, by property name. */
export const contactUnified: UnifiedProperties = {
  ...Object.fromEntries(Object.entries(textProperties).map(([field, name]) => [name, field])),
  email: 'emails',
  ...Object.fromEntries(Object.values(phoneProperties).map((name) => [name, 'phones'])),
  ...Object.fromEntries(Object.values(addressProperties).map((name) => [name, 'addresses'])),
  createdate: 'createdAt',
  lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

function emailsOf(properties: Properties): readonly EmailAddress[] {
  const parsed = EmailAddress.safeParse({ address: text(properties, 'email'), kind: 'other', primary: true });
  return parsed.success ? [parsed.data] : [];
}

function phonesOf(properties: Properties): readonly PhoneNumber[] {
  return Object.entries(phoneProperties).flatMap(([kind, key]) => {
    const parsed = PhoneNumber.safeParse({ number: text(properties, key), kind, primary: kind === 'work' });
    return parsed.success ? [parsed.data] : [];
  });
}

/** The unified contact of a HubSpot contact record, with the primary company it links to. */
export function contactOf(record: VendorRecord, view: View, linked: Linked = {}): Contact {
  const { properties } = record;
  const details = texts(properties, textProperties);
  const emails = emailsOf(properties);
  const name = [details['firstName'], details['lastName']].filter((part) => part !== undefined).join(' ');
  return Contact.parse({
    ...metaOf(record, view),
    ...details,
    ...linked,
    name: name === '' ? (emails[0]?.address ?? record.id) : name,
    emails,
    phones: phonesOf(properties),
    addresses: addressOf(properties, addressProperties),
    status: 'active',
  });
}

function emailSent(emails: ContactUpdate['emails']): Outcome<Sent> {
  if (emails === undefined) return { ok: true, value: {} };
  const [first, ...rest] = emails;
  if (rest.length > 0) return invalid('emails', 'HubSpot keeps one email address on a contact. Give at most one.');
  return { ok: true, value: { email: first?.address ?? '' } };
}

const onePerKind = 'HubSpot keeps one work, one mobile and one fax number on a contact. Give at most one of each.';

function phoneSent(phones: ContactUpdate['phones']): Outcome<Sent> {
  if (phones === undefined) return { ok: true, value: {} };
  const sent = new Map<string, string>(Object.values(phoneProperties).map((key) => [key, '']));
  for (const { kind, number } of phones) {
    const key = Object.entries(phoneProperties).find(([name]) => name === kind)?.[1];
    if (key === undefined || sent.get(key) !== '') return invalid('phones', onePerKind);
    sent.set(key, number);
  }
  return { ok: true, value: Object.fromEntries(sent) };
}

/** The HubSpot properties to send for a create or an update of a contact. */
export function contactProperties(changes: ContactUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  return joinSent(contactUnified, clear, [
    { ok: true, value: textSent(changes, textProperties) },
    emailSent(changes.emails),
    phoneSent(changes.phones),
    addressSent(changes.addresses, addressProperties, 'HubSpot keeps one address on a contact. Give at most one.'),
    customSent(changes.customFields, view.settings),
  ]);
}
