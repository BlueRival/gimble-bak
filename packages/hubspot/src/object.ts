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
import type { Linked, Links } from './links.js';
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
  /** Reads what the records link to, such as a contact's primary company. Absent for an object that reads no links. */
  readonly links?: (ctx: CallContext, ids: readonly string[]) => Promise<Outcome<Links>>;
  readonly read: (record: VendorRecord, view: View, linked: Linked) => R;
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

const unlinked: Links = new Map();

async function linksOf<R, U>({ ctx, target }: At<R, U>, records: readonly VendorRecord[]): Promise<Outcome<Links>> {
  if (target.links === undefined || records.length === 0) return { ok: true, value: unlinked };
  return target.links(
    ctx,
    records.map(({ id }) => id),
  );
}

const readWith =
  <R, U>({ read }: Target<R, U>, view: View, links: Links) =>
  (record: VendorRecord) =>
    read(record, view, links.get(record.id) ?? {});

async function pageOf<R, U>(at: At<R, U>, records: Page<VendorRecord>, view: View): Promise<Outcome<Page<R>>> {
  const links = await linksOf(at, records.items);
  if (!links.ok) return links;
  return { ok: true, value: { ...records, items: records.items.map(readWith(at.target, view, links.value)) } };
}

async function readOne<R, U>(at: At<R, U>, record: VendorRecord, view: View): Promise<Outcome<R>> {
  const links = await linksOf(at, [record]);
  return links.ok ? { ok: true, value: readWith(at.target, view, links.value)(record) } : links;
}

/** A record and the view it is read with. */
interface Fetched {
  readonly record: VendorRecord;
  readonly view: View;
}

async function fetchRecord<R, U>({ ctx }: At<R, U>, sent: HttpRequest, view: View): Promise<Outcome<Fetched>> {
  const got = await ctx.http.json(sent, VendorRecord, classify);
  return got.ok ? { ok: true, value: { record: got.value.value, view } } : got;
}

interface Write<U> {
  readonly sent: HttpRequest;
  readonly changes: U;
  readonly clear: readonly string[];
}

/** Sends the properties of a create or an update, and returns the record HubSpot returns. */
async function write<R, U>(at: At<R, U>, { sent, changes, clear }: Write<U>): Promise<Outcome<Fetched>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const properties = at.target.properties(changes, view.value, clear);
  if (!properties.ok) return properties;
  return fetchRecord(at, { ...sent, body: { kind: 'json', value: { properties: properties.value } } }, view.value);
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
  return got.ok ? pageOf(at, got.value, view.value) : got;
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
  return pageOf(at, { items, ...nextOf(found.value.after) }, view.value);
}

async function get<R, U>(at: At<R, U>, id: string, fields: readonly FieldKey[] | undefined): Promise<Outcome<R>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const query = { properties: propertyNames(view.value, fields).join(',') };
  const got = await fetchRecord(at, { ...request(at.target, 'get', recordUrl(at.target, id)), query }, view.value);
  return got.ok ? readOne(at, got.value.record, got.value.view) : got;
}

/**
 * Creates a record. Its links are not read: Gimble sends none, and a failed read after the record exists would report
 * a create that happened as failed, inviting a retry that makes a second record.
 */
async function create<R, U>(at: At<R, U>, changes: U): Promise<Outcome<R>> {
  const sent: HttpRequest = { ...request(at.target, 'create', at.target.url), method: 'POST', retrySafe: false };
  const got = await write(at, { sent, changes, clear: [] });
  return got.ok ? { ok: true, value: at.target.read(got.value.record, got.value.view, {}) } : got;
}

async function update<R, U>(at: At<R, U>, id: string, edit: Omit<Write<U>, 'sent'>): Promise<Outcome<R>> {
  const sent: HttpRequest = { ...request(at.target, 'update', recordUrl(at.target, id)), method: 'PATCH' };
  const got = await write(at, { sent, ...edit });
  return got.ok ? readOne(at, got.value.record, got.value.view) : got;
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
    create: (ctx, changes) => create(at(ctx), changes),
    update: (ctx, id, { changes, options }) => update(at(ctx), id, { changes, clear: options.clear ?? [] }),
    delete: (ctx, id) => remove(at(ctx), id),
    listDeleted: (ctx, query) => deletedPage(ctx, { url, operation: operation(target, 'list_deleted') }, query),
  };
}
