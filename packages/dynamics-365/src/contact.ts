// Contacts as unified contacts. Written from:
// reference/entities/contact
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Contact, ContactCreate, ContactUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, kept, readOnly, readWrite, required } from './features.js';
import { contactOf, contactSent } from './map/contact.js';
import { personSearch } from './person-search.js';
import { editOf, recordHandlers } from './records.js';

const handlers = recordHandlers<Contact, ContactUpdate>({
  objectType: 'contact',
  read: contactOf,
  sent: contactSent,
  columns: ['statecode'],
  active: 'statecode eq 0',
});

export const contacts: ObjectHandler<Contact, ContactCreate, ContactUpdate> = {
  list: handlers.list,
  get: handlers.get,
  create: handlers.create,
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
  search: personSearch('contact', handlers),
};

export const contactFeatures: FeatureOf<'contact'> = {
  ...common,
  searchFields: ['email', 'phone'],
  searchConsistency: 'immediate',
  customFields: true,
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: required,
    title: readWrite,
    ownerId: kept,
    companyId: readWrite,
    birthday: readWrite,
    emails: readWrite,
    phones: readWrite,
    addresses: readWrite,
    status: readOnly,
  },
};
