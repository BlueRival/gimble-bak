// Salesforce accounts as unified companies. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_account.htm (Name is required; OwnerId always names a user; an account has no status;
// a deleted account goes to the Recycle Bin and can be undeleted)
import type { Company, CompanyCreate, CompanyUpdate, ObjectCapabilities } from 'gimble';
import type { ObjectHandler } from 'gimble/connector';
import { readOnly, readWrite, unreadable } from './features.js';
import { accountSent, companyOf } from './map/company.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Company, CompanyUpdate>({
  objectType: 'company',
  sobject: 'Account',
  read: companyOf,
  sent: accountSent,
});

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
};

export const companyFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: { ...readWrite, requiredOnCreate: true, clearable: false },
    domain: readOnly,
    website: readWrite,
    industry: readWrite,
    description: readWrite,
    employeeCount: readWrite,
    annualRevenue: readWrite,
    emails: unreadable,
    status: unreadable,
    phones: readWrite,
    addresses: readWrite,
    parentCompanyId: readWrite,
    ownerId: { ...readWrite, clearable: false },
  },
};
