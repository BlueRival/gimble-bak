// The company handlers: Pipedrive organizations. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST /organizations; GET, PATCH, DELETE
// /organizations/{id}; GET /organizations/search: "only full exact matches", "not case sensitive", limit up to 100)
import type { Company, CompanyCreate, CompanyUpdate, FieldKey, ListQuery, ObjectCapabilities, Page } from 'gimble';
import type { RemoteId, SearchQuery } from 'gimble';
import {
  type CallContext,
  fail,
  type HttpRequest,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from 'gimble/connector';
import { v2 } from './api.js';
import { classify, messages } from './classify.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { companyOf, organizationSent } from './map/company.js';
import type { View } from './map/record.js';
import { OneOrganization, type Organization, OrganizationPage, OrganizationSearch } from './vendor/organization.js';

/** The most organizations on one page of a list, and of a search. */
const maxPage = 500;
const maxSearch = 100;
const numeric = /^\d+$/;

function request(ctx: CallContext, name: string, path: string): HttpRequest {
  return {
    method: 'GET',
    url: v2(ctx.credentials, path),
    operation: `company.${name}`,
    retrySafe: true,
    auth: 'grant',
  };
}

async function viewOf(ctx: CallContext): Promise<Outcome<View>> {
  const definitions = await ctx.fields.definitions('company');
  if (!definitions.ok) return definitions;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  return { ok: true, value: { definitions: definitions.value, settings: settings.value } };
}

/** Reads organizations as companies, with only the custom fields asked for (all when absent). */
const reader = (view: View, wanted: readonly FieldKey[] | undefined) => (organization: Organization) => {
  const company = companyOf(organization, view);
  if (wanted === undefined) return company;
  const kept = new Set<string>(wanted);
  const fields = Object.entries(company.customFields).filter(([key]) => kept.has(key));
  return { ...company, customFields: Object.fromEntries(fields) };
};

const nextOf = (cursor: string | null | undefined) => (cursor ? { nextCursor: cursor } : {});

/** The query of a list. Changes come oldest first from the start of the second, as the filter takes whole seconds. */
function listQuery({ modifiedSince, cursor, pageSize }: ListQuery): Readonly<Record<string, string>> {
  return {
    limit: String(Math.min(pageSize ?? 100, maxPage)),
    sort_by: modifiedSince === undefined ? 'id' : 'update_time',
    sort_direction: 'asc',
    ...(modifiedSince === undefined ? {} : { updated_since: `${modifiedSince.slice(0, 19)}Z` }),
    ...(cursor === undefined ? {} : { cursor }),
  };
}

/** False for a company changed before `since`, which the whole-second filter lets through. */
const changedSince = (since: string | undefined) => (company: Company) =>
  since === undefined || company.updatedAt === undefined || Date.parse(company.updatedAt) >= Date.parse(since);

async function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<Company>>> {
  const view = await viewOf(ctx);
  if (!view.ok) return view;
  const got = await ctx.http.json(
    { ...request(ctx, 'list', 'organizations'), query: listQuery(query) },
    OrganizationPage,
    classify,
  );
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  const items = (data ?? []).map(reader(view.value, query.fields)).filter(changedSince(query.modifiedSince));
  return { ok: true, value: { items, ...nextOf(more?.next_cursor) } };
}

async function get(ctx: CallContext, id: RemoteId, wanted: readonly FieldKey[] | undefined): Promise<Outcome<Company>> {
  if (numeric.exec(id) === null) return fail('not_found', messages[404]);
  const view = await viewOf(ctx);
  if (!view.ok) return view;
  const got = await ctx.http.json(request(ctx, 'get', `organizations/${id}`), OneOrganization, classify);
  return got.ok ? { ok: true, value: reader(view.value, wanted)(got.value.value.data) } : got;
}

/** Sends a create or an update, and reads back the organization Pipedrive returns. */
async function write(
  ctx: CallContext,
  sent: HttpRequest,
  edit: { readonly changes: CompanyUpdate; readonly clear: readonly string[] },
): Promise<Outcome<Company>> {
  const view = await viewOf(ctx);
  if (!view.ok) return view;
  const body = organizationSent(edit.changes, view.value, edit.clear);
  if (!body.ok) return body;
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value: body.value } }, OneOrganization, classify);
  return got.ok ? { ok: true, value: companyOf(got.value.value.data, view.value) } : got;
}

function create(ctx: CallContext, changes: CompanyCreate) {
  const sent = { ...request(ctx, 'create', 'organizations'), method: 'POST', retrySafe: false } as const;
  return write(ctx, sent, { changes, clear: [] });
}

function update(
  ctx: CallContext,
  id: RemoteId,
  edit: { readonly changes: CompanyUpdate; readonly clear: readonly string[] },
) {
  if (numeric.exec(id) === null) return Promise.resolve(fail('not_found', messages[404]));
  return write(ctx, { ...request(ctx, 'update', `organizations/${id}`), method: 'PATCH' }, edit);
}

async function remove(ctx: CallContext, id: RemoteId): Promise<Outcome<void>> {
  if (numeric.exec(id) === null) return fail('not_found', messages[404]);
  const done = await ctx.http.text({ ...request(ctx, 'delete', `organizations/${id}`), method: 'DELETE' }, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

/** Finds the ids of the organizations with exactly the name asked for. The vendor match ignores case; this does not. */
async function namesMatching(ctx: CallContext, { value, cursor, pageSize }: SearchQuery) {
  const query = {
    term: value,
    fields: 'name',
    exact_match: 'true',
    limit: String(Math.min(pageSize ?? maxSearch, maxSearch)),
    ...(cursor === undefined ? {} : { cursor }),
  };
  const got = await ctx.http.json(
    { ...request(ctx, 'search', 'organizations/search'), query },
    OrganizationSearch,
    classify,
  );
  if (!got.ok) return got;
  const name = normalizeName(value);
  const items = got.value.value.data?.items ?? [];
  const ids = items.filter(({ item }) => normalizeName(item.name ?? '') === name).map(({ item }) => String(item.id));
  return { ok: true, value: { ids, ...nextOf(got.value.value.additional_data?.next_cursor) } } as const;
}

async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Company>>> {
  if (query.field !== 'name') return fail('unsupported', 'Pipedrive companies can be searched by name only.');
  const found = await namesMatching(ctx, query);
  if (!found.ok) return found;
  const { ids, ...next } = found.value;
  if (ids.length === 0) return { ok: true, value: { items: [], ...next } };
  const view = await viewOf(ctx);
  if (!view.ok) return view;
  const got = await ctx.http.json(
    { ...request(ctx, 'list', 'organizations'), query: { ids: ids.join(',') } },
    OrganizationPage,
    classify,
  );
  if (!got.ok) return got;
  return { ok: true, value: { items: (got.value.value.data ?? []).map(reader(view.value, undefined)), ...next } };
}

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list,
  get: (ctx, id, { fields }) => get(ctx, id, fields),
  create,
  update: (ctx, id, { changes, options }) => update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => remove(ctx, id),
  search,
};

/** What companies support. */
export const companyFeatures: Omit<ObjectCapabilities, 'operations'> = {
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
    employeeCount: readWrite,
    annualRevenue: unreadable,
    parentCompanyId: unreadable,
    ownerId: readWrite,
    emails: unreadable,
    phones: unreadable,
    addresses: readWrite,
    status: readOnly,
  },
};
