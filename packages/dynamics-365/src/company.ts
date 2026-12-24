// Accounts as unified companies. Written from:
// reference/entities/account
// webapi/query/filter-rows (text comparisons ignore case; contains)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Company, CompanyCreate, CompanyUpdate, Page, SearchQuery } from '@gimble/server';
import {
  type CallContext,
  fail,
  type FeatureOf,
  normalizeDomain,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from '@gimble/server/connector';
import { common, kept, readOnly, readWrite, required } from './features.js';
import { accountSent, companyOf } from './map/company.js';
import { quoted } from './query.js';
import { editOf, recordHandlers } from './records.js';

const handlers = recordHandlers<Company, CompanyUpdate>({
  objectType: 'company',
  read: companyOf,
  sent: accountSent,
  columns: ['statecode'],
  active: 'statecode eq 0',
});

/** How a search finds its rows, and which of them have the value exactly. */
function matchOf({ field, value }: SearchQuery) {
  if (field === 'name') {
    const name = normalizeName(value);
    const same = (company: Company) => normalizeName(company.name) === name;
    return { condition: `name eq ${quoted(value.trim())}`, same };
  }
  const domain = normalizeDomain(value);
  const same = (company: Company) => company.domain === domain;
  return { condition: `contains(websiteurl,${quoted(domain)})`, same };
}

async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Company>>> {
  if (query.field !== 'name' && query.field !== 'domain') {
    return fail('unsupported', 'This CRM searches companies by name or domain only.');
  }
  if (query.field === 'domain' && normalizeDomain(query.value) === '') return { ok: true, value: { items: [] } };
  const { condition, same } = matchOf(query);
  const { cursor } = query;
  const page = await handlers.search(ctx, { condition, ...(cursor === undefined ? {} : { cursor }) });
  return page.ok ? { ok: true, value: { ...page.value, items: page.value.items.filter(same) } } : page;
}

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list: handlers.list,
  get: handlers.get,
  create: handlers.create,
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
  search,
};

export const companyFeatures: FeatureOf<'company'> = {
  ...common,
  searchFields: ['domain', 'name'],
  searchConsistency: 'immediate',
  customFields: true,
  fields: {
    name: required,
    domain: readOnly,
    website: readWrite,
    industry: readWrite,
    description: readWrite,
    employeeCount: readWrite,
    annualRevenue: readWrite,
    emails: readOnly,
    status: readOnly,
    phones: readWrite,
    addresses: readWrite,
    parentCompanyId: readWrite,
    ownerId: kept,
  },
};
