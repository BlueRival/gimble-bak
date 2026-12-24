// Zoho CRM accounts as unified companies. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Account_Name is mandatory)
// https://www.zoho.com/crm/developer/docs/api/v8/search-records.html (a query sees a record at once; search may not)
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
import { containing, textCondition } from './coql.js';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { accountSent, companyOf } from './map/company.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Company, CompanyUpdate>({
  objectType: 'company',
  module: 'Accounts',
  read: companyOf,
  sent: accountSent,
});

/** How a search finds its rows, and which of them have the value exactly. */
function matchOf({ field, value }: SearchQuery) {
  if (field === 'name') {
    const name = normalizeName(value);
    return {
      condition: textCondition('Account_Name', value.trim()),
      same: (company: Company) => normalizeName(company.name) === name,
    };
  }
  const domain = normalizeDomain(value);
  return { condition: containing('Website', domain), same: (company: Company) => company.domain === domain };
}

async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Company>>> {
  if (query.field !== 'name' && query.field !== 'domain') {
    return fail('unsupported', 'This CRM searches companies by name or domain only.');
  }
  const { condition, same } = matchOf(query);
  if (condition === undefined) return { ok: true, value: { items: [] } };
  const page = await handlers.search(ctx, {
    condition,
    ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
  });
  return page.ok ? { ok: true, value: { ...page.value, items: page.value.items.filter(same) } } : page;
}

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
  search,
};

export const companyFeatures: FeatureOf<'company'> = {
  modifiedSince: 'reliable',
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
