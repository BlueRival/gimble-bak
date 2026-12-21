// The contact handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/get-contacts
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { Contact, ContactCreate, ContactUpdate, ObjectCapabilities, SearchQuery } from 'gimble';
import { normalizeEmail } from 'gimble/connector';
import { contactOf, contactProperties } from './map/contact.js';
import { primaryCompanies } from './links.js';
import { objectHandler, type Matcher } from './object.js';
import { readOnly, readWrite, unreadable } from './features.js';

/** The HubSpot filter for a search by email, and the test each record it returns must pass to be an exact match. */
function matcherOf({ value }: SearchQuery): Matcher {
  const email = normalizeEmail(value);
  return {
    filter: { propertyName: 'email', operator: 'EQ', value: email },
    matches: ({ properties }) => normalizeEmail(properties['email'] ?? '') === email,
  };
}

const contact = {
  objectType: 'contact',
  path: 'contacts',
  modifiedProperty: 'lastmodifieddate',
  read: contactOf,
  properties: contactProperties,
} as const;

export const contacts = objectHandler<Contact, ContactCreate, ContactUpdate>({
  ...contact,
  links: primaryCompanies,
  matcherOf,
});

/** Contacts written for a lead, read back without the company each one links to, which a lead does not show. */
export const leadContacts = objectHandler<Contact, ContactCreate, ContactUpdate>(contact);

/** What contacts support. */
export const contactFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: ['email'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: readWrite,
    title: readWrite,
    ownerId: readWrite,
    companyId: readOnly,
    birthday: unreadable,
    emails: { ...readWrite, clearable: false },
    phones: { ...readWrite, clearable: false },
    addresses: { ...readWrite, clearable: false },
    status: readOnly,
  },
};
