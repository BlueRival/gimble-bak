// Salesforce contacts as unified contacts. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_contact.htm (Name is read only; LastName is required; OwnerId cannot be empty; AccountId
// is the parent account; a contact has no status; a deleted contact goes to the Recycle Bin and can be undeleted)
import type { Contact, ContactCreate, ContactUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { contactOf, contactSent } from './map/contact.js';
import { recordHandlers } from './records.js';
import { personMatch, searchBy } from './search.js';

const handlers = recordHandlers<Contact, ContactUpdate>({
  objectType: 'contact',
  sobject: 'Contact',
  mergeColumn: 'MasterRecordId',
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
  search: searchBy(handlers.search, { email: personMatch }),
};

export const contactFeatures: FeatureOf<'contact'> = {
  modifiedSince: 'best_effort',
  searchFields: ['email'],
  searchConsistency: 'immediate',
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
