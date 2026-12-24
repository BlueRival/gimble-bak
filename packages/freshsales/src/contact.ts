// Contacts. Written from these sections of https://developers.freshworks.com/crm/api/:
// #contacts (the related records a contact is read with)
// #forget_a_contact (a hard delete is a call of its own, so a delete can be undone)
import type { Contact, ContactCreate, ContactUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, kept, readOnly, readWrite, unreadable } from './features.js';
import { contactOf, contactSent } from './map/contact.js';
import { byView } from './pages.js';
import { recordHandlers } from './records.js';
import { searchOf } from './search.js';

const names = { objectType: 'contact', path: 'contacts', name: 'contact' } as const;
const { found, ...handlers } = recordHandlers<Contact, ContactUpdate>({
  ...names,
  include: 'owner,sales_accounts',
  lister: byView(),
  needs: ['custom_field', 'address', 'sales_accounts'],
  read: contactOf,
  sent: contactSent,
  needsCurrent: ({ companyId, emails }) => companyId !== undefined || emails !== undefined,
});

export const contacts = {
  ...handlers,
  search: searchOf({ ...names, searchFields: ['email', 'name'], found }),
} satisfies ObjectHandler<Contact, ContactCreate, ContactUpdate>;

export const contactFeatures: FeatureOf<'contact'> = {
  ...common,
  deletion: 'recoverable',
  searchFields: ['email', 'name'],
  searchConsistency: 'eventual',
  customFields: true,
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: kept,
    title: readWrite,
    emails: readWrite,
    phones: readWrite,
    addresses: readWrite,
    // A contact with companies must have a primary one, so it can be changed and not emptied.
    companyId: kept,
    ownerId: readWrite,
    birthday: unreadable,
    status: readOnly,
  },
};
