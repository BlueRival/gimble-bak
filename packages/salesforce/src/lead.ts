// Salesforce leads as unified leads. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_lead.htm (Name is read only; LastName and Company are required; Status cannot be empty;
// the conversion fields are read only; a lead has no status; a deleted lead goes to the Recycle Bin and can be
// undeleted)
import type { Lead, LeadCreate, LeadUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { leadColumns, leadOf, leadSent } from './map/lead.js';
import { recordHandlers } from './records.js';
import { personMatch, searchBy } from './search.js';

const handlers = recordHandlers<Lead, LeadUpdate>({
  objectType: 'lead',
  sobject: 'Lead',
  mergeColumn: 'MasterRecordId',
  read: leadOf,
  sent: leadSent,
  columns: leadColumns,
});

export const leads: ObjectHandler<Lead, LeadCreate, LeadUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
  search: searchBy(handlers.search, { email: personMatch }),
};

const required = { ...readWrite, requiredOnCreate: true, clearable: false };

export const leadFeatures: FeatureOf<'lead'> = {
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
    lastName: required,
    title: readWrite,
    ownerId: { ...readWrite, clearable: false },
    companyName: required,
    website: readWrite,
    source: readWrite,
    leadStatus: { ...readWrite, clearable: false },
    emails: readWrite,
    phones: readWrite,
    addresses: readWrite,
    converted: readOnly,
    convertedAt: unreadable,
    convertedContactId: readOnly,
    convertedCompanyId: readOnly,
    convertedDealId: readOnly,
    status: unreadable,
  },
};
