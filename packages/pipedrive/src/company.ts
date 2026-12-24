// The company handlers: Pipedrive organizations. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizations/search: "only full exact matches",
// "not case sensitive", limit up to 100)
import type { Company, CompanyCreate, CompanyUpdate, Page, SearchQuery } from '@gimble/server';
import {
  type CallContext,
  fail,
  type FeatureOf,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from '@gimble/server/connector';
import { classify } from './classify.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { companyOf, organizationSent } from './map/company.js';
import { nextOf, recordHandlers, request } from './records.js';
import { Organization, OrganizationSearch } from './vendor/organization.js';

/** The most hits on one page of a search. */
const maxSearch = 100;

const handlers = recordHandlers<Organization, Company, CompanyUpdate>({
  objectType: 'company',
  path: 'organizations',
  schema: Organization,
  read: companyOf,
  sent: organizationSent,
});

/** Finds the ids of the organizations with exactly the name asked for. The vendor match ignores case; this does not. */
async function namesMatching(ctx: CallContext, { value, cursor, pageSize }: SearchQuery) {
  const query = {
    term: value,
    fields: 'name',
    exact_match: 'true',
    limit: String(Math.min(pageSize ?? maxSearch, maxSearch)),
    ...(cursor === undefined ? {} : { cursor }),
  };
  const sent = { ...request(ctx, 'company.search', 'organizations/search'), query };
  const got = await ctx.http.json(sent, OrganizationSearch, classify);
  if (!got.ok) return got;
  const name = normalizeName(value);
  const items = got.value.value.data?.items ?? [];
  const ids = items.filter(({ item }) => normalizeName(item.name ?? '') === name).map(({ item }) => String(item.id));
  return { ok: true, value: { ids, next: nextOf(got.value.value.additional_data?.next_cursor) } } as const;
}

async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Company>>> {
  if (query.field !== 'name') return fail('unsupported', 'This CRM searches companies by name only.');
  const matched = await namesMatching(ctx, query);
  return matched.ok ? handlers.found(ctx, matched.value) : matched;
}

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  search,
};

/** What companies support. */
export const companyFeatures: FeatureOf<'company'> = {
  modifiedSince: 'reliable',
  searchFields: ['name'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: { ...readWrite, requiredOnCreate: true, clearable: false },
    domain: unreadable,
    website: readWrite,
    industry: readWrite,
    description: unreadable,
    employeeCount: { ...readWrite, clearable: false },
    annualRevenue: unreadable,
    parentCompanyId: unreadable,
    ownerId: { ...readWrite, clearable: false },
    emails: unreadable,
    phones: unreadable,
    addresses: readWrite,
    status: readOnly,
  },
};
