// The handlers every HubSpot CRM object shares, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-companies
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/create-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/update-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/delete-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { FieldKey, ListQuery, ObjectType, Page, SearchQuery } from '@gimble/server';
import type { CallContext, HttpBody, HttpRequest, ObjectHandler, Outcome } from '@gimble/server/connector';
import { objectsUrl } from './api.js';
import { queueKey, queueOwned } from './map/queue.js';
import { classify } from './classify.js';
import { deletedPage } from './deleted.js';
import type { Linked, Links } from './links.js';
import type { Created, Sent, View } from './map/record.js';
import { relinked, type Relinks } from './relink.js';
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
export interface ObjectSpec<R, U, L = Linked> {
  /** The unified object, which names the operations and the field definitions. */
  readonly objectType: ObjectType;
  /** The object in HubSpot paths, such as `companies`. */
  readonly path: string;
  /** The property that holds the time of the last change. */
  readonly modifiedProperty: string;
  /** Reads what the records link to, such as a contact's primary company. Absent for an object that reads no links. */
  readonly links?: (ctx: CallContext, ids: readonly string[]) => Promise<Outcome<Links<L>>>;
  /** The unified record. `linked` is absent when the record links to nothing. */
  readonly read: (record: VendorRecord, view: View, linked: L | undefined) => R;
  readonly properties: (changes: U, view: View, clear: readonly string[]) => Outcome<Sent>;
  /** What a create sends besides the properties of the fields, at the time `now`. Absent when it sends nothing more. */
  readonly created?: (changes: U, now: number) => Outcome<Created<L>>;
  /** The changes to its links an update asks for. Absent for an object whose links an update does not change. */
  readonly relinks?: Relinks<U>;
  /** The search for a query. Absent for an object that cannot be searched. */
  readonly matcherOf?: (query: SearchQuery) => Matcher;
}

/** One call to one object. */
interface At<R, U, L> {
  readonly ctx: CallContext;
  readonly target: Target<R, U, L>;
}

/** One object's spec with its addresses worked out. */
interface Target<R, U, L> extends ObjectSpec<R, U, L> {
  readonly url: string;
  readonly searchUrl: string;
}

async function viewOf<R, U, L>({ ctx, target }: At<R, U, L>): Promise<Outcome<View>> {
  const definitions = await ctx.fields.definitions(target.objectType);
  if (!definitions.ok) return definitions;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  return { ok: true, value: { definitions: definitions.value, settings: settings.value } };
}

/**
 * The properties to ask for: those behind unified fields, and the custom fields asked for (all when absent). The queue
 * field is no property: it is read from the owner property, which backs a unified field.
 */
function propertyNames({ definitions }: View, wanted: readonly FieldKey[] | undefined): readonly string[] {
  const asked = definitions.filter(
    ({ key, unifiedField }) =>
      key !== queueKey && (unifiedField !== undefined || wanted === undefined || wanted.includes(key)),
  );
  return asked.map(({ key }) => key);
}

const operation = ({ objectType }: { readonly objectType: ObjectType }, name: string) => `${objectType}.${name}`;
const recordUrl = ({ url }: { readonly url: string }, id: string) => `${url}/${encodeURIComponent(id)}`;
const nextOf = (after: string | undefined) => (after === undefined ? {} : { nextCursor: after });

function request(target: { readonly objectType: ObjectType }, name: string, url: string): HttpRequest {
  return { method: 'GET', url, operation: operation(target, name), retrySafe: true, auth: 'grant' };
}

async function linksOf<R, U, L>(
  { ctx, target }: At<R, U, L>,
  records: readonly VendorRecord[],
): Promise<Outcome<Links<L>>> {
  if (target.links === undefined || records.length === 0) return { ok: true, value: new Map() };
  return target.links(
    ctx,
    records.map(({ id }) => id),
  );
}

const readWith =
  <R, U, L>({ read }: Target<R, U, L>, view: View, links: Links<L>) =>
  (record: VendorRecord) =>
    read(queueOwned(record, view), view, links.get(record.id));

async function pageOf<R, U, L>(at: At<R, U, L>, records: Page<VendorRecord>, view: View): Promise<Outcome<Page<R>>> {
  const links = await linksOf(at, records.items);
  if (!links.ok) return links;
  return { ok: true, value: { ...records, items: records.items.map(readWith(at.target, view, links.value)) } };
}

async function readOne<R, U, L>(at: At<R, U, L>, record: VendorRecord, view: View): Promise<Outcome<R>> {
  const links = await linksOf(at, [record]);
  return links.ok ? { ok: true, value: readWith(at.target, view, links.value)(record) } : links;
}

/** A record and the view it is read with. */
interface Fetched {
  readonly record: VendorRecord;
  readonly view: View;
}

async function fetchRecord<R, U, L>({ ctx }: At<R, U, L>, sent: HttpRequest, view: View): Promise<Outcome<Fetched>> {
  const got = await ctx.http.json(sent, VendorRecord, classify);
  return got.ok ? { ok: true, value: { record: got.value.value, view } } : got;
}

interface Write<U, L> {
  readonly sent: HttpRequest;
  readonly changes: U;
  readonly clear: readonly string[];
  readonly created?: Created<L>;
  /** What to send instead when there is no property to write. */
  readonly whenEmpty?: HttpRequest;
}

/** The body of a create or an update: the properties, and on a create the records to associate the new one with. */
function bodyOf<L>(properties: Sent, created: Created<L> | undefined): HttpBody {
  if (created === undefined) return { kind: 'json', value: { properties } };
  const associations = created.associations.map(({ id, typeId }) => ({
    to: { id },
    types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: typeId }],
  }));
  const value = { properties: { ...properties, ...created.properties } };
  return { kind: 'json', value: associations.length === 0 ? value : { ...value, associations } };
}

/** Sends a create or an update, and returns the record HubSpot returns. */
async function write<R, U, L>(
  at: At<R, U, L>,
  { sent, changes, clear, created, whenEmpty }: Write<U, L>,
): Promise<Outcome<Fetched>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const properties = at.target.properties(changes, view.value, clear);
  if (!properties.ok) return properties;
  if (whenEmpty !== undefined && Object.keys(properties.value).length === 0)
    return fetchRecord(at, whenEmpty, view.value);
  return fetchRecord(at, { ...sent, body: bodyOf(properties.value, created) }, view.value);
}

async function listPage<R, U, L>({ ctx, target }: At<R, U, L>, view: View, query: ListQuery) {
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

function changedPage<R, U, L>({ ctx, target }: At<R, U, L>, view: View, query: ListQuery & { modifiedSince: string }) {
  const { searchUrl: url, modifiedProperty } = target;
  const limit = Math.min(query.pageSize ?? maxSearchPage, maxSearchPage);
  const properties = propertyNames(view, query.fields);
  // A search request, so it counts against the search rate limit.
  return syncPage(ctx, { url, operation: operation(target, 'search'), modifiedProperty, properties, limit }, query);
}

async function list<R, U, L>(at: At<R, U, L>, query: ListQuery): Promise<Outcome<Page<R>>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const { modifiedSince } = query;
  const got = await (modifiedSince === undefined
    ? listPage(at, view.value, query)
    : changedPage(at, view.value, { ...query, modifiedSince }));
  return got.ok ? pageOf(at, got.value, view.value) : got;
}

async function find<R, U, L>(at: At<R, U, L>, matcher: Matcher, query: SearchQuery): Promise<Outcome<Page<R>>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const { target } = at;
  const { filter, matches } = matcher;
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

async function get<R, U, L>(at: At<R, U, L>, id: string, fields: readonly FieldKey[] | undefined): Promise<Outcome<R>> {
  const view = await viewOf(at);
  if (!view.ok) return view;
  const query = { properties: propertyNames(view.value, fields).join(',') };
  const got = await fetchRecord(at, { ...request(at.target, 'get', recordUrl(at.target, id)), query }, view.value);
  return got.ok ? readOne(at, got.value.record, got.value.view) : got;
}

/**
 * Creates a record. Its links are not read back: the record links to what the create sent, and a failed read after the
 * record exists would report a create that happened as failed, inviting a retry that makes a second record.
 */
async function create<R, U, L>(at: At<R, U, L>, changes: U): Promise<Outcome<R>> {
  const created = at.target.created?.(changes, at.ctx.clock.now());
  if (created !== undefined && !created.ok) return created;
  const sent: HttpRequest = { ...request(at.target, 'create', at.target.url), method: 'POST', retrySafe: false };
  const got = await write(at, {
    sent,
    changes,
    clear: [],
    ...(created === undefined ? {} : { created: created.value }),
  });
  return got.ok ? { ok: true, value: at.target.read(got.value.record, got.value.view, created?.value.linked) } : got;
}

async function update<R, U, L>(at: At<R, U, L>, id: string, edit: Omit<Write<U, L>, 'sent'>): Promise<Outcome<R>> {
  const relinks = at.target.relinks?.(edit.changes, edit.clear) ?? { ok: true, value: [] };
  if (!relinks.ok) return relinks;
  const sent: HttpRequest = { ...request(at.target, 'update', recordUrl(at.target, id)), method: 'PATCH' };
  if (relinks.value.length === 0) {
    const got = await write(at, { sent, ...edit });
    return got.ok ? readOne(at, got.value.record, got.value.view) : got;
  }
  // The fields go first: that call says whether the record exists. With no field to write, a read says it.
  const got = await write(at, { sent, ...edit, whenEmpty: request(at.target, 'get', recordUrl(at.target, id)) });
  if (!got.ok) return got;
  const done = await relinked(at.ctx, id, relinks.value);
  return done.ok ? get(at, id, undefined) : done;
}

async function remove<R, U, L>({ ctx, target }: At<R, U, L>, id: string): Promise<Outcome<void>> {
  const done = await ctx.http.text({ ...request(target, 'delete', recordUrl(target, id)), method: 'DELETE' }, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

/** The search handler of an object that can be searched. */
function searchOf<R, C extends U, U, L>(target: Target<R, U, L>): Pick<ObjectHandler<R, C, U>, 'search'> {
  const { matcherOf } = target;
  if (matcherOf === undefined) return {};
  return { search: (ctx, query) => find({ ctx, target }, matcherOf(query), query) };
}

/** The handlers of one HubSpot object: every operation, and search when the object can be searched. */
export type Handlers<R, C, U> = Required<Omit<ObjectHandler<R, C, U>, 'search'>> &
  Pick<ObjectHandler<R, C, U>, 'search'>;

/** The handlers of one HubSpot object. */
export function objectHandler<R, C extends U, U, L = Linked>(spec: ObjectSpec<R, U, L>): Handlers<R, C, U> {
  const url = objectsUrl(spec.path);
  const target: Target<R, U, L> = { ...spec, url, searchUrl: `${url}/search` };
  const at = (ctx: CallContext): At<R, U, L> => ({ ctx, target });
  return {
    list: (ctx, query) => list(at(ctx), query),
    ...searchOf<R, C, U, L>(target),
    get: (ctx, id, { fields }) => get(at(ctx), id, fields),
    create: (ctx, changes) => create(at(ctx), changes),
    update: (ctx, id, { changes, options }) => update(at(ctx), id, { changes, clear: options.clear ?? [] }),
    delete: (ctx, id) => remove(at(ctx), id),
    listDeleted: (ctx, query) => deletedPage(ctx, { url, operation: operation(target, 'list_deleted') }, query),
  };
}
