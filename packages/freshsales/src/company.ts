// Accounts as unified companies. Written from these sections of https://developers.freshworks.com/crm/api/:
// #accounts (the related records an account is read with)
// #forget_account (a hard delete is a call of its own, so a delete can be undone)
import type { Company, CompanyCreate, CompanyUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, readOnly, readWrite, required, unreadable } from './features.js';
import { companyOf, companySent } from './map/company.js';
import { byView } from './pages.js';
import { recordHandlers } from './records.js';
import { searchOf } from './search.js';

const names = { objectType: 'company', path: 'sales_accounts', name: 'sales_account' } as const;
const { found, ...handlers } = recordHandlers<Company, CompanyUpdate>({
  ...names,
  include: 'owner,industry_type',
  lister: byView(),
  needs: ['custom_field', 'address'],
  read: companyOf,
  sent: companySent,
});

export const companies = {
  ...handlers,
  search: searchOf({ ...names, searchFields: ['name'], found }),
} satisfies ObjectHandler<Company, CompanyCreate, CompanyUpdate>;

export const companyFeatures: FeatureOf<'company'> = {
  ...common,
  deletion: 'recoverable',
  searchFields: ['name'],
  searchConsistency: 'eventual',
  customFields: true,
  fields: {
    name: required,
    domain: unreadable,
    website: readWrite,
    industry: readWrite,
    description: unreadable,
    employeeCount: unreadable,
    annualRevenue: readWrite,
    emails: unreadable,
    phones: readWrite,
    addresses: readWrite,
    parentCompanyId: readWrite,
    ownerId: readWrite,
    status: readOnly,
  },
};
