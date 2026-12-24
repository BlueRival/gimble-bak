// Zoho CRM contacts as unified contacts. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Last_Name is mandatory)
import type { Contact, ContactCreate, ContactUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { contactOf, contactSent } from './map/contact.js';
import { personSearch } from './person-search.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Contact, ContactUpdate>({
  objectType: 'contact',
  module: 'Contacts',
  read: contactOf,
  sent: contactSent,
});

export const contacts: ObjectHandler<Contact, ContactCreate, ContactUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
  search: personSearch('contact', handlers),
};

export const contactFeatures: FeatureOf<'contact'> = {
  modifiedSince: 'reliable',
  searchFields: ['email', 'phone'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: { ...readWrite, requiredOnCreate: true, clearable: false },
    title: readWrite,
    ownerId: { ...readWrite, clearable: false },
    companyId: readWrite,
    birthday: readWrite,
    emails: readWrite,
    phones: readWrite,
    addresses: readWrite,
    status: unreadable,
  },
};
