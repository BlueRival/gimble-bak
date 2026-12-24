// The handlers every table shares, written from:
// webapi/create-table-row (POST /{set}; Prefer: return=representation gives the row back)
// webapi/update-delete-table-rows (PATCH /{set}({id}) with If-Match, so that it never creates; DELETE)
// webapi/perform-conditional-operations-using-web-api (If-Match with the version read before)
// webapi/query/join-tables ($expand, for the code of the currency)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { FieldKey, JsonObject, ListQuery, Page, RemoteId } from '@gimble/server';
import { type CallContext, fail, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { classify, messages } from './classify.js';
import type { Relationship } from './map/links.js';
import { type AnyChanges, changesLink, columnOf, currenciesNamed, invalid, type View } from './map/record.js';
import { type Query, request, selectAll, selectPage, sending } from './query.js';
import { type Table, tables } from './tables.js';
import { Relationships } from './vendor/field.js';
import { guid, Id, type Row, rowOf } from './vendor/record.js';

/** One kind of record: the table that holds it and how it becomes a unified record and back. */
export interface RecordKind<Unified, Changes extends AnyChanges> {
  readonly objectType: keyof typeof tables;
  readonly read: (record: Row, view: View) => Unified;
  readonly sent: (changes: Changes, view: View, clear: readonly string[]) => Outcome<JsonObject>;
  /** Columns that are always read, whether or not the organization lists them as fields. */
  readonly columns: readonly string[];
  /** Related rows to read with each record, besides the currency. */
  readonly expand?: string;
  /** The condition for the rows a list gives when archived records are not asked for. */
  readonly active?: string;
  /** The most rows to read at once, when it is less than the vendor allows. */
  readonly maxPage?: number;
  /** False for a table whose records have no currency and no fields of their own. */
  readonly fields?: false;
  /** Adds to the rows what the table does not hold. */
  readonly complete?: (ctx: CallContext, rows: readonly Row[]) => Promise<Outcome<readonly Row[]>>;
}

/** What a write needs of a kind. */
type Writable<Changes extends AnyChanges> = Omit<RecordKind<never, Changes>, 'read'>;

export const notFound = () => fail('not_found', messages.missing);

type AnyKind = Pick<RecordKind<never, never>, 'objectType' | 'fields' | 'columns' | 'expand'>;

async function viewOf(ctx: CallContext, { objectType, fields }: AnyKind): Promise<Outcome<View>> {
  if (fields === false) return { ok: true, value: { definitions: [], settings: {} } };
  const definitions = await ctx.fields.definitions(objectType);
  if (!definitions.ok) return definitions;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  return { ok: true, value: { definitions: definitions.value, settings: settings.value } };
}

/** The view with only the custom fields asked for. A field that backs a unified field always stays. */
function narrowed(view: View, wanted: readonly FieldKey[] | undefined): View {
  const definitions = view.definitions.filter(
    ({ key, type, unifiedField }) =>
      type !== 'unsupported' && (unifiedField !== undefined || wanted === undefined || wanted.includes(key)),
  );
  return { ...view, definitions };
}

/** The columns and the related rows to read. */
function shapeOf({ columns, expand, fields }: AnyKind, { definitions }: View): Query {
  const every = new Set(['createdon', 'modifiedon', ...columns, ...definitions.map(columnOf)]);
  const currency = fields === false ? undefined : 'transactioncurrencyid($select=isocurrencycode)';
  const related = [currency, expand].filter((each) => each !== undefined);
  return { $select: [...every].join(','), ...(related.length === 0 ? {} : { $expand: related.join(',') }) };
}

/** What a list or a search reads. */
type Wanted = ListQuery & { readonly condition?: string };

function filterOf(active: string | undefined, { condition, modifiedSince, includeArchived }: Wanted): Query {
  const conditions = [
    condition,
    modifiedSince === undefined ? undefined : `modifiedon ge ${modifiedSince}`,
    includeArchived === true ? undefined : active,
  ].filter((each) => each !== undefined);
  return conditions.length === 0 ? {} : { $filter: conditions.join(' and ') };
}

async function selected<Unified, Changes extends AnyChanges>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  wanted: Wanted & { readonly operation: string },
): Promise<Outcome<Page<Unified>>> {
  const every = await viewOf(ctx, kind);
  if (!every.ok) return every;
  const { set, key } = tables[kind.objectType];
  const view = narrowed(every.value, wanted.fields);
  const query = { ...shapeOf(kind, view), ...filterOf(kind.active, wanted), $orderby: `modifiedon,${key}` };
  const pageSize = Math.min(wanted.pageSize ?? Infinity, kind.maxPage ?? 5000);
  const operation = `${kind.objectType}.${wanted.operation}`;
  const page = await selectPage(ctx, { operation, set, query, cursor: wanted.cursor, pageSize }, rowOf(key));
  if (!page.ok) return page;
  const rows = await completed(kind, ctx, page.value.items);
  return rows.ok ? { ok: true, value: { ...page.value, items: rows.value.map((row) => kind.read(row, view)) } } : rows;
}

const completed = async (
  { complete }: Pick<RecordKind<never, never>, 'complete'>,
  ctx: CallContext,
  rows: readonly Row[],
): Promise<Outcome<readonly Row[]>> =>
  complete === undefined || rows.length === 0 ? { ok: true, value: rows } : complete(ctx, rows);

async function get<Unified, Changes extends AnyChanges>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, fields }: { readonly id: RemoteId; readonly fields?: readonly FieldKey[] | undefined },
): Promise<Outcome<Unified>> {
  if (!guid.test(id)) return notFound();
  const every = await viewOf(ctx, kind);
  if (!every.ok) return every;
  const { set, key } = tables[kind.objectType];
  const view = narrowed(every.value, fields);
  const sent = { ...request(ctx, `${kind.objectType}.get`, `${set}(${id})`), query: shapeOf(kind, view) };
  const got = await ctx.http.json(sent, rowOf(key), classify);
  if (!got.ok) return got;
  const rows = await completed(kind, ctx, [got.value.value]);
  if (!rows.ok) return rows;
  const [row] = rows.value;
  return row === undefined ? notFound() : { ok: true, value: kind.read(row, view) };
}

const CurrencyRow = z.looseObject({ transactioncurrencyid: Id, isocurrencycode: z.string() });

async function currenciesOf(ctx: CallContext, operation: string): Promise<Outcome<ReadonlyMap<string, string>>> {
  const query = { $select: 'isocurrencycode', $filter: 'statecode eq 0' };
  const got = await selectAll(ctx, { operation, set: 'transactioncurrencies', query }, CurrencyRow);
  if (!got.ok) return got;
  const codes = got.value.map((row) => [row.isocurrencycode, row.transactioncurrencyid] as const);
  return { ok: true, value: new Map(codes) };
}

async function relationshipsOf(
  ctx: CallContext,
  operation: string,
  { name }: Table,
): Promise<Outcome<readonly Relationship[]>> {
  const path = `EntityDefinitions(LogicalName='${name}')/ManyToOneRelationships`;
  const query = { $select: 'ReferencingAttribute,ReferencedEntity,ReferencingEntityNavigationPropertyName' };
  const got = await ctx.http.json({ ...request(ctx, operation, path), query }, Relationships, classify);
  if (!got.ok) return got;
  const value = got.value.value.value.map((each) => ({
    column: each.ReferencingAttribute,
    table: each.ReferencedEntity,
    name: each.ReferencingEntityNavigationPropertyName,
  }));
  return { ok: true, value };
}

type Learned = Pick<View, 'currencies' | 'relationships'>;
type Operated = AnyKind & { readonly operation: string };

/** The relationships of the table, when a write changes a custom field that goes through one. */
async function learnLinks(ctx: CallContext, kind: Operated, needed: boolean): Promise<Outcome<Learned>> {
  if (!needed) return { ok: true, value: {} };
  const got = await relationshipsOf(ctx, kind.operation, tables[kind.objectType]);
  return got.ok ? { ok: true, value: { relationships: got.value } } : got;
}

/** The currencies of the organization, when a write names one. */
async function learnCurrencies(ctx: CallContext, kind: Operated, needed: boolean): Promise<Outcome<Learned>> {
  if (!needed) return { ok: true, value: {} };
  const got = await currenciesOf(ctx, kind.operation);
  return got.ok ? { ok: true, value: { currencies: got.value } } : got;
}

/** What a write needs to know. */
async function writeView(ctx: CallContext, kind: Operated, changes: AnyChanges): Promise<Outcome<View>> {
  const view = await viewOf(ctx, kind);
  if (!view.ok) return view;
  const custom = Object.entries(changes.customFields ?? {});
  const links = await learnLinks(
    ctx,
    kind,
    custom.some(([key, each]) => changesLink(key, each, view.value)),
  );
  if (!links.ok) return links;
  const currencies = await learnCurrencies(ctx, kind, currenciesNamed(changes).length > 0);
  return currencies.ok ? { ok: true, value: { ...view.value, ...links.value, ...currencies.value } } : currencies;
}

export interface Edit<Changes> {
  readonly changes: Changes;
  readonly clear: readonly string[];
  /** The version the record must still have. */
  readonly expectedVersion?: string | undefined;
}

/** The fields that hold a value: a new record has nothing to empty. */
const filled = (body: JsonObject): JsonObject =>
  Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));

const etag = /^(?:W\/)?"[^"]*"$/;
const badVersion = () => invalid('expectedVersion', 'Give the version of the record as it was read.');

/** Changes columns of a record that exists. */
export async function patch(
  target: HttpRequest,
  ctx: CallContext,
  { body, version = '*' }: { readonly body: JsonObject; readonly version?: string | undefined },
): Promise<Outcome<void>> {
  if (version !== '*' && !etag.test(version)) return badVersion();
  const done = await ctx.http.text(
    { ...sending(target, 'PATCH', body), headers: { ...target.headers, 'if-match': version } },
    classify,
  );
  return done.ok ? { ok: true, value: undefined } : done;
}

async function insert<Changes extends AnyChanges>(
  kind: Writable<Changes>,
  ctx: CallContext,
  changes: Changes,
): Promise<Outcome<RemoteId>> {
  const operation = `${kind.objectType}.create`;
  const view = await writeView(ctx, { ...kind, operation }, changes);
  if (!view.ok) return view;
  const body = kind.sent(changes, view.value, []);
  if (!body.ok) return body;
  const { set, key } = tables[kind.objectType];
  const sent: HttpRequest = {
    ...sending(request(ctx, operation, set), 'POST', filled(body.value)),
    headers: { prefer: 'return=representation' },
    query: { $select: key },
  };
  const got = await ctx.http.json(sent, rowOf(key), classify);
  return got.ok ? { ok: true, value: got.value.value.id } : got;
}

async function change<Changes extends AnyChanges>(
  kind: Writable<Changes>,
  ctx: CallContext,
  { id, changes, clear, expectedVersion }: Edit<Changes> & { readonly id: RemoteId },
): Promise<Outcome<void>> {
  if (!guid.test(id)) return notFound();
  const operation = `${kind.objectType}.update`;
  const view = await writeView(ctx, { ...kind, operation }, changes);
  if (!view.ok) return view;
  const body = kind.sent(changes, view.value, clear);
  if (!body.ok) return body;
  const target = request(ctx, operation, `${tables[kind.objectType].set}(${id})`);
  if (Object.keys(body.value).length === 0) return { ok: true, value: undefined };
  return patch(target, ctx, { body: body.value, version: expectedVersion });
}

async function remove(
  objectType: keyof typeof tables,
  ctx: CallContext,
  { id, version = '*' }: { readonly id: RemoteId; readonly version?: string | undefined },
): Promise<Outcome<void>> {
  if (!guid.test(id)) return notFound();
  if (version !== '*' && !etag.test(version)) return badVersion();
  const target = request(ctx, `${objectType}.delete`, `${tables[objectType].set}(${id})`);
  const headers = version === '*' ? target.headers : { ...target.headers, 'if-match': version };
  const done = await ctx.http.text({ ...target, method: 'DELETE', ...(headers ? { headers } : {}) }, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

/** The handlers of one kind of record, with the operations named `<objectType>.<operation>`. */
export function recordHandlers<Unified, Changes extends AnyChanges>(kind: RecordKind<Unified, Changes>) {
  const read = (ctx: CallContext, id: RemoteId, fields?: readonly FieldKey[]) => get(kind, ctx, { id, fields });
  return {
    list: (ctx: CallContext, query: Wanted) => selected(kind, ctx, { ...query, operation: 'list' }),
    /** The records that meet a condition. */
    search: (ctx: CallContext, query: Wanted) => selected(kind, ctx, { ...query, operation: 'search' }),
    get: (ctx: CallContext, id: RemoteId, { fields }: { readonly fields?: readonly FieldKey[] }) =>
      read(ctx, id, fields),
    /** Creates a record, and gives its id only. */
    insert: (ctx: CallContext, changes: Changes) => insert(kind, ctx, changes),
    create: async (ctx: CallContext, changes: Changes): Promise<Outcome<Unified>> => {
      const made = await insert(kind, ctx, changes);
      return made.ok ? read(ctx, made.value) : made;
    },
    /** Changes a record, and reads nothing back. */
    change: (ctx: CallContext, id: RemoteId, edit: Edit<Changes>) => change(kind, ctx, { ...edit, id }),
    update: async (ctx: CallContext, id: RemoteId, edit: Edit<Changes>): Promise<Outcome<Unified>> => {
      const done = await change(kind, ctx, { ...edit, id });
      return done.ok ? read(ctx, id) : done;
    },
    remove: (ctx: CallContext, id: RemoteId, version: string | undefined) =>
      remove(kind.objectType, ctx, { id, version }),
  };
}

/** The part of an update that every table takes the same way. */
export const editOf = <Changes>({ changes, options }: Given<Changes>): Edit<Changes> => ({
  changes,
  clear: options.clear ?? [],
  expectedVersion: options.expectedVersion,
});
interface Given<Changes> {
  readonly changes: Changes;
  readonly options: { readonly clear?: readonly string[]; readonly expectedVersion?: string };
}
