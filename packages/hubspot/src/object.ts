// The handlers every HubSpot CRM object shares, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-companies
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/create-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/update-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/delete-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { FieldKey, ListQuery, ObjectType, Page, SearchQuery } from 'gimble';
import type { CallContext, HttpRequest, ObjectHandler, Outcome } from 'gimble/connector';
import { objectsUrl } from './api.js';
import { classify } from './classify.js';
import { deletedPage } from './deleted.js';
import type { Sent, View } from './map/record.js';
import { maxSearchPage, search, syncPage, type Filter } from './search.js';
import { RecordPage, VendorRecord } from './vendor/record.js';

/** The most records HubSpot returns on one page of a list. */
const maxPage = 100;

/** A HubSpot filter for a search, and the test each record it returns must pass to be an exact match. */
export interface Matcher {
  readonly filter: Filter;
  readonly matches: (record: VendorRecord) => boolean;
}

/** What one HubSpot object needs on top of what every object shares. */
export interface ObjectSpec<R, U> {
  /** The unified object, which names the operations and the field definitions. */
  readonly objectType: ObjectType;
  /** The object in HubSpot paths, such as `companies`. */
  readonly path: string;
  /** The property that holds the time of the last change. */
  readonly modifiedProperty: string;
  readonly read: (record: VendorRecord, view: View) => R;
  readonly properties: (changes: U, view: View, clear: readonly string[]) => Outcome<Sent>;
  readonly matcherOf: (query: SearchQuery) => Matcher;
}

/** One call to one object. */
interface At<R, U> {
  readonly ctx: CallContext;
  readonly target: Target<R, U>;
}

/** One object's spec with its addresses worked out. */
interface Target<R, U> extends ObjectSpec<R, U> {
  readonly url: string;
  readonly searchUrl: string;
}

async function viewOf<R, U>({ ctx, target }: At<R, U>): Promise<Outcome<View>> {
  const definitions = await ctx.fields.definitions(target.objectType);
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

const operation = ({ objectType }: { readonly objectType: ObjectType }, name: string) => `${objectType}.${name}`;
const recordUrl = ({ url }: { readonly url: string }, id: string) => `${url}/${encodeURIComponent(id)}`;
const nextOf = (after: string | undefined) => (after === undefined ? {} : { nextCursor: after });

function request(target: { readonly objectType: ObjectType }, name: string, url: string): HttpRequest {
  return { method: 'GET', url, operation: operation(target, name), retrySafe: true, auth: 'grant' };
}

function pageOf<R, U>({ read }: Target<R, U>, records: Page<VendorRecord>, view: View): Page<R> {
  return { ...records, items: records.items.map((record) => read(record, view)) };
}

async function send<R, U>({ ctx, target }: At<R, U>, sent: HttpRequest, view: View): Promise<Outcome<R>> {
  const got = await ctx.http.json(sent, VendorRecord, classify);
  return got.ok ? { ok: true, value: target.read(got.value.value, view) } : got;
}

interface Write<U> {
  readonly sent: HttpRequest;
  readonly changes: U;
  readonly clear: readonly string[];
}

/** Sends the properties of a create or an update, and maps the record HubSpot returns. */
async function write<R, U>(at: At<R, U>, { sent, changes, clear }: Write<U>): Promise<Outcome<R>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const properties = at.target.properties(changes, view.value, clear);
  if (!properties.ok) return properties;
  return send(at, { ...sent, body: { kind: 'json', value: { properties: properties.value } } }, view.value);
}

async function listPage<R, U>({ ctx, target }: At<R, U>, view: View, query: ListQuery) {
  const { cursor, pageSize, fields } = query;
  const sent = {
    ...request(target, 'list', target.url),
    query: {
      limit: String(Math.min(pageSize ?? maxPage, maxPage)),
      properties: propertyNames(view, fields).join(','),
      ...(cursor === undefined ? {} : { after: cursor }),
    },
  };
  const got = await ctx.http.json(sent, RecordPage, classify);
  if (!got.ok) return got;
  const { results, paging } = got.value.value;
  return { ok: true, value: { items: results, ...nextOf(paging?.next?.after) } } as const;
}

function changedPage<R, U>({ ctx, target }: At<R, U>, view: View, query: ListQuery & { modifiedSince: string }) {
  const { searchUrl: url, modifiedProperty } = target;
  const limit = Math.min(query.pageSize ?? maxSearchPage, maxSearchPage);
  const properties = propertyNames(view, query.fields);
  // A search request, so it counts against the search rate limit.
  return syncPage(ctx, { url, operation: operation(target, 'search'), modifiedProperty, properties, limit }, query);
}

async function list<R, U>(at: At<R, U>, query: ListQuery): Promise<Outcome<Page<R>>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const { modifiedSince } = query;
  const got = await (modifiedSince === undefined
    ? listPage(at, view.value, query)
    : changedPage(at, view.value, { ...query, modifiedSince }));
  return got.ok ? { ok: true, value: pageOf(at.target, got.value, view.value) } : got;
}

async function find<R, U>(at: At<R, U>, query: SearchQuery): Promise<Outcome<Page<R>>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const { target } = at;
  const { filter, matches } = target.matcherOf(query);
  const { cursor } = query;
  const found = await search(at.ctx, {
    url: target.searchUrl,
    operation: operation(target, 'search'),
    filter,
    properties: propertyNames(view.value, undefined),
    limit: Math.min(query.pageSize ?? maxSearchPage, maxSearchPage),
    ...(cursor === undefined ? {} : { after: cursor }),
  });
  if (!found.ok) return found;
  const items = found.value.results.filter(matches);
  return { ok: true, value: pageOf(target, { items, ...nextOf(found.value.after) }, view.value) };
}

async function get<R, U>(at: At<R, U>, id: string, fields: readonly FieldKey[] | undefined): Promise<Outcome<R>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const query = { properties: propertyNames(view.value, fields).join(',') };
  return send(at, { ...request(at.target, 'get', recordUrl(at.target, id)), query }, view.value);
}

async function remove<R, U>({ ctx, target }: At<R, U>, id: string): Promise<Outcome<void>> {
  const done = await ctx.http.text({ ...request(target, 'delete', recordUrl(target, id)), method: 'DELETE' }, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

/** The handlers of one HubSpot object. */
export function objectHandler<R, C extends U, U>(spec: ObjectSpec<R, U>): ObjectHandler<R, C, U> {
  const url = objectsUrl(spec.path);
  const target: Target<R, U> = { ...spec, url, searchUrl: `${url}/search` };
  const at = (ctx: CallContext): At<R, U> => ({ ctx, target });
  return {
    list: (ctx, query) => list(at(ctx), query),
    search: (ctx, query) => find(at(ctx), query),
    get: (ctx, id, { fields }) => get(at(ctx), id, fields),
    create: (ctx, changes) => {
      const sent: HttpRequest = { ...request(target, 'create', url), method: 'POST', retrySafe: false };
      return write(at(ctx), { sent, changes, clear: [] });
    },
    update: (ctx, id, { changes, options }) => {
      const sent: HttpRequest = { ...request(target, 'update', recordUrl(target, id)), method: 'PATCH' };
      return write(at(ctx), { sent, changes, clear: options.clear ?? [] });
    },
    delete: (ctx, id) => remove(at(ctx), id),
    listDeleted: (ctx, query) => deletedPage(ctx, { url, operation: operation(target, 'list_deleted') }, query),
  };
}
