// The company handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-companies
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/create-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/update-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/delete-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { Company, CompanyCreate, CompanyUpdate, SearchQuery } from '@gimble/server';
import { type FeatureOf, normalizeDomain, normalizeName } from '@gimble/server/connector';
import { companyToParent } from './links.js';
import { companyOf, companyProperties } from './map/company.js';
import { entry } from './map/record.js';
import { objectHandler, type Matcher } from './object.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { primaryRelink } from './relink.js';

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

const parent = 'parentCompanyId';
const parentRelink = primaryRelink(parent, companyToParent);

const base = objectHandler<Company, CompanyCreate, CompanyUpdate, string | undefined>({
  objectType: 'company',
  path: 'companies',
  modifiedProperty: 'hs_lastmodifieddate',
  read: (record, view, parentId) => companyOf(record, view, parentId),
  // The property that shows the parent is HubSpot's own: the parent is changed through its association.
  properties: (changes, view, clear) =>
    companyProperties(
      changes,
      view,
      clear.filter((name) => name !== parent),
    ),
  created: ({ parentCompanyId: id }) => ({
    ok: true,
    value: {
      properties: {},
      associations: id === undefined ? [] : [{ id, typeId: companyToParent.typeId }],
      linked: id,
    },
  }),
  relinks: ({ parentCompanyId }, clear) => ({ ok: true, value: parentRelink(parentCompanyId, clear) }),
  matcherOf,
});

const update: typeof base.update = async (ctx, id, edit) => {
  const got = await base.update(ctx, id, edit);
  const { parentCompanyId } = edit.changes;
  if (!got.ok || (parentCompanyId === undefined && !(edit.options.clear ?? []).includes(parent))) return got;
  // The property that shows the parent can still hold the old one, so the parent is given as it was written.
  const { parentCompanyId: _, ...company } = got.value;
  return { ok: true, value: { ...company, ...entry(parent, parentCompanyId) } };
};

export const companies: typeof base = { ...base, update };

/** What companies support. */
export const companyFeatures: FeatureOf<'company'> = {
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
    parentCompanyId: readWrite,
    ownerId: readWrite,
    emails: unreadable,
    phones: { ...readWrite, clearable: false },
    addresses: { ...readWrite, clearable: false },
    status: readOnly,
  },
};
