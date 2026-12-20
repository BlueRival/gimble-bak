// The company handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-companies
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/create-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/update-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/delete-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type {
  Company,
  CompanyCreate,
  CompanyUpdate,
  FieldKey,
  ListQuery,
  ObjectCapabilities,
  Page,
  SearchQuery,
} from 'gimble';
import {
  normalizeDomain,
  normalizeName,
  type CallContext,
  type HttpRequest,
  type ObjectHandler,
  type Outcome,
} from 'gimble/connector';
import { objectsUrl } from './api.js';
import { classify } from './classify.js';
import { deletedPage } from './deleted.js';
import { companyOf, companyProperties, type View } from './map/company.js';
import { maxSearchPage, search, syncPage, type Filter } from './search.js';
import { RecordPage, VendorRecord } from './vendor/record.js';

const url = objectsUrl('companies');
/** The most records HubSpot returns on one page of a list. */
const maxPage = 100;

async function viewOf(ctx: CallContext): Promise<Outcome<View>> {
  const definitions = await ctx.fields.definitions('company');
  if (!definitions.ok) return definitions;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  return { ok: true, value: { definitions: definitions.value, settings: settings.value } };
}

/** The properties to ask for: those behind unified fields, and the custom fields asked for (all when absent). */
function propertyNames({ definitions }: View, wanted: readonly FieldKey[] | undefined): readonly string[] {
  const asked = definitions.filter(
    ({ key, unifiedField }) => unifiedField !== undefined || wanted === undefined || wanted.includes(key),
  );
  return asked.map(({ key }) => key);
}

const request = (operation: string, target: string, retrySafe: boolean): HttpRequest => ({
  method: 'GET',
  url: target,
  operation,
  retrySafe,
  auth: 'grant',
});

async function send(ctx: CallContext, sent: HttpRequest, view: View): Promise<Outcome<Company>> {
  const got = await ctx.http.json(sent, VendorRecord, classify);
  return got.ok ? { ok: true, value: companyOf(got.value.value, view) } : got;
}

interface Write {
  readonly changes: CompanyUpdate;
  readonly clear: readonly string[];
}

/** Sends the properties of a create or an update to `target`, and maps the record HubSpot returns. */
async function write(ctx: CallContext, target: HttpRequest, { changes, clear }: Write): Promise<Outcome<Company>> {
  const view = await viewOf(ctx);
  if (!view.ok) return view;
  const properties = companyProperties(changes, view.value, clear);
  if (!properties.ok) return properties;
  return send(ctx, { ...target, body: { kind: 'json', value: { properties: properties.value } } }, view.value);
}

const recordUrl = (id: string) => `${url}/${encodeURIComponent(id)}`;
const searchUrl = `${url}/search`;

function pageOf(records: Page<VendorRecord>, view: View): Page<Company> {
  return { ...records, items: records.items.map((record) => companyOf(record, view)) };
}

async function listPage(ctx: CallContext, view: View, { cursor, pageSize, fields }: ListQuery) {
  const query = {
    limit: String(Math.min(pageSize ?? maxPage, maxPage)),
    properties: propertyNames(view, fields).join(','),
    ...(cursor === undefined ? {} : { after: cursor }),
  };
  const got = await ctx.http.json({ ...request('company.list', url, true), query }, RecordPage, classify);
  if (!got.ok) return got;
  const { results, paging } = got.value.value;
  const next = paging?.next?.after;
  return { ok: true, value: { items: results, ...(next === undefined ? {} : { nextCursor: next }) } } as const;
}

async function changedPage(ctx: CallContext, view: View, query: ListQuery & { readonly modifiedSince: string }) {
  const limit = Math.min(query.pageSize ?? maxSearchPage, maxSearchPage);
  // A search request, so it counts against the search rate limit.
  const sync = { url: searchUrl, operation: 'company.search', properties: propertyNames(view, query.fields), limit };
  return syncPage(ctx, sync, query);
}

/** The HubSpot filter for a search, and the test each record it returns must pass to be an exact match. */
function matcherOf({ field, value }: SearchQuery): { filter: Filter; matches: (record: VendorRecord) => boolean } {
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

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list: async (ctx, query) => {
    const view = await viewOf(ctx);
    if (!view.ok) return view;
    const { modifiedSince } = query;
    const got = await (modifiedSince === undefined
      ? listPage(ctx, view.value, query)
      : changedPage(ctx, view.value, { ...query, modifiedSince }));
    return got.ok ? { ok: true, value: pageOf(got.value, view.value) } : got;
  },
  search: async (ctx, query) => {
    const view = await viewOf(ctx);
    if (!view.ok) return view;
    const { filter, matches } = matcherOf(query);
    const limit = Math.min(query.pageSize ?? maxSearchPage, maxSearchPage);
    const properties = propertyNames(view.value, undefined);
    const { cursor } = query;
    const sent = {
      url: searchUrl,
      operation: 'company.search',
      filter,
      properties,
      limit,
      ...(cursor === undefined ? {} : { after: cursor }),
    };
    const found = await search(ctx, sent);
    if (!found.ok) return found;
    const { results, after } = found.value;
    const items = results.filter(matches);
    return { ok: true, value: pageOf({ items, ...(after === undefined ? {} : { nextCursor: after }) }, view.value) };
  },
  get: async (ctx, id, { fields }) => {
    const view = await viewOf(ctx);
    if (!view.ok) return view;
    const query = { properties: propertyNames(view.value, fields).join(',') };
    return send(ctx, { ...request('company.get', recordUrl(id), true), query }, view.value);
  },
  create: (ctx, changes) => {
    const target = { ...request('company.create', url, false), method: 'POST' as const };
    return write(ctx, target, { changes, clear: [] });
  },
  update: (ctx, id, { changes, options }) => {
    const target = { ...request('company.update', recordUrl(id), true), method: 'PATCH' as const };
    return write(ctx, target, { changes, clear: options.clear ?? [] });
  },
  delete: async (ctx, id) => {
    const target = { ...request('company.delete', recordUrl(id), true), method: 'DELETE' as const };
    const done = await ctx.http.text(target, classify);
    return done.ok ? { ok: true, value: undefined } : done;
  },
  listDeleted: (ctx, query) => deletedPage(ctx, { url, operation: 'company.list_deleted' }, query),
};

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
