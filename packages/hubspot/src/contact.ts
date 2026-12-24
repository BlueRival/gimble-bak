// The contact handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/get-contacts
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { Contact, ContactCreate, ContactUpdate, SearchQuery } from '@gimble/server';
import { type FeatureOf, normalizeEmail } from '@gimble/server/connector';
import { contactOf, contactProperties } from './map/contact.js';
import { contactToCompany, primaryCompanies } from './links.js';
import { objectHandler, type Matcher } from './object.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { primaryRelink } from './relink.js';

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

const companyRelink = primaryRelink('companyId', contactToCompany);

export const contacts = objectHandler<Contact, ContactCreate, ContactUpdate>({
  ...contact,
  links: primaryCompanies,
  created: ({ companyId }) => ({
    ok: true,
    value: {
      properties: {},
      associations: companyId === undefined ? [] : [{ id: companyId, typeId: contactToCompany.typeId }],
      linked: companyId === undefined ? {} : { companyId },
    },
  }),
  relinks: ({ companyId }, clear) => ({ ok: true, value: companyRelink(companyId, clear) }),
  matcherOf,
});

/** Contacts written for a lead, read back without the company each one links to, which a lead does not show. */
export const leadContacts = objectHandler<Contact, ContactCreate, ContactUpdate>(contact);

/** What contacts support. */
export const contactFeatures: FeatureOf<'contact'> = {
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
    companyId: readWrite,
    birthday: unreadable,
    emails: { ...readWrite, clearable: false },
    phones: { ...readWrite, clearable: false },
    addresses: { ...readWrite, clearable: false },
    status: readOnly,
  },
};
