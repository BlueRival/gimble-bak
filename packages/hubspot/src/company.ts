// The company handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-companies
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/create-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/update-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/delete-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { Company, CompanyCreate, CompanyUpdate, ObjectCapabilities, SearchQuery } from 'gimble';
import { normalizeDomain, normalizeName } from 'gimble/connector';
import { companyOf, companyProperties } from './map/company.js';
import { objectHandler, type Matcher } from './object.js';

/** The HubSpot filter for a search, and the test each record it returns must pass to be an exact match. */
function matcherOf({ field, value }: SearchQuery): Matcher {
  if (field === 'domain') {
    const domain = normalizeDomain(value);
    const values = [domain, `www.${domain}`];
    return {
      filter: { propertyName: 'domain', operator: 'IN', values },
      matches: ({ properties }) => normalizeDomain(properties['domain'] ?? '') === domain,
    };
  }
  const name = normalizeName(value);
  return {
    filter: { propertyName: 'name', operator: 'EQ', value: name },
    matches: ({ properties }) => normalizeName(properties['name'] ?? '') === name,
  };
}

export const companies = objectHandler<Company, CompanyCreate, CompanyUpdate>({
  objectType: 'company',
  path: 'companies',
  modifiedProperty: 'hs_lastmodifieddate',
  read: companyOf,
  properties: companyProperties,
  matcherOf,
});

const readWrite = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
const readOnly = { readable: true, writable: 'never', requiredOnCreate: false, clearable: false } as const;

/** What companies support. */
export const companyFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: ['domain', 'name'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: { ...readWrite, requiredOnCreate: true, clearable: false },
    domain: readWrite,
    website: readWrite,
    industry: readWrite,
    description: readWrite,
    employeeCount: readWrite,
    annualRevenue: readWrite,
    parentCompanyId: readOnly,
    ownerId: readWrite,
    emails: { ...readOnly, readable: false },
    phones: { ...readWrite, clearable: false },
    addresses: { ...readWrite, clearable: false },
    status: readOnly,
  },
};
