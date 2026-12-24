// Salesforce accounts as unified companies. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_account.htm (Name is required; OwnerId always names a user; an account has no status;
// a deleted account goes to the Recycle Bin and can be undeleted)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/
// sforce_api_calls_soql_select_comparisonoperators.htm (LIKE matches a domain anywhere in the website)
import type { Company, CompanyCreate, CompanyUpdate } from '@gimble/server';
import { type FeatureOf, normalizeDomain, type ObjectHandler } from '@gimble/server/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { accountSent, companyOf } from './map/company.js';
import { recordHandlers } from './records.js';
import { type Match, nameMatch, searchBy } from './search.js';
import { soqlContaining } from './soql.js';

const handlers = recordHandlers<Company, CompanyUpdate>({
  objectType: 'company',
  sobject: 'Account',
  mergeColumn: 'MasterRecordId',
  read: companyOf,
  sent: accountSent,
});

function domainMatch(value: string): Match<Company> {
  const domain = normalizeDomain(value);
  return { condition: `Website LIKE ${soqlContaining(domain)}`, same: (company) => company.domain === domain };
}

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
  search: searchBy(handlers.search, { name: nameMatch, domain: domainMatch }),
};

export const companyFeatures: FeatureOf<'company'> = {
  modifiedSince: 'best_effort',
  searchFields: ['domain', 'name'],
  searchConsistency: 'immediate',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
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
