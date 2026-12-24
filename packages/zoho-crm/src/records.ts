// The handlers every Zoho CRM module shares, written from these pages under
// https://www.zoho.com/crm/developer/docs/api/v8/
// get-records.html (GET /{module}/{id}: every field of the record), insert-records.html (POST /{module}),
// update-records.html (PUT /{module}/{id}), delete-records.html (DELETE /{module}/{id}) and get-deleted-records.html
// (GET /{module}/deleted). Lists and searches are queries (coql.ts).
import {
  type DeletedRecord,
  type FieldKey,
  type JsonObject,
  type ListQuery,
  type ObjectType,
  type Page,
  type RemoteId,
} from '@gimble/server';
import { type CallContext, type DeletedQuery, fail, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { rest } from './api.js';
import { classifyWrite, messages } from './classify.js';
import { readMaybe, select } from './coql.js';
import type { View } from './map/record.js';
import { instantOf, zohoTime } from './map/time.js';
import { type DeletedRow, DeletedRows, type Info, OneRow, type Row, Rows, Written, zohoId } from './vendor/record.js';

/** One kind of record: the module that holds it and how it becomes a unified record and back. */
export interface RecordKind<Unified, Changes> {
  readonly objectType: ObjectType;
  /** The API name of the module, such as `Accounts`. */
  readonly module: string;
  readonly read: (record: Row, view: View) => Unified;
  readonly sent: (changes: Changes, view: View, clear: readonly string[]) => Outcome<JsonObject>;
  /** Fields a list always reads, whether or not the account lists them as fields. */
  readonly columns?: readonly string[];
  /** Adds to the rows of a query what a query does not give. */
  readonly complete?: (ctx: CallContext, page: Page<Row>) => Promise<Outcome<Page<Row>>>;
}

export async function viewOf(ctx: CallContext, objectType: ObjectType): Promise<Outcome<View>> {
  const definitions = await ctx.fields.definitions(objectType);
  if (!definitions.ok) return definitions;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  return { ok: true, value: { definitions: definitions.value, settings: settings.value } };
}

const notFound = () => fail('not_found', messages.missing);

export const request = (ctx: Pick<CallContext, 'credentials'>, operation: string, path: string): HttpRequest => ({
  method: 'GET',
  url: rest(ctx.credentials, path),
  operation,
  retrySafe: true,
  auth: 'grant',
});

/** The view with only the custom fields asked for. A field that backs a unified field always stays. */
function narrowed(view: View, wanted: readonly FieldKey[] | undefined): View {
  const definitions = view.definitions.filter(
    ({ key, type, unifiedField }) =>
      type !== 'unsupported' && (unifiedField !== undefined || wanted === undefined || wanted.includes(key)),
  );
  return { ...view, definitions };
}

/** What a list or a search reads. */
type Wanted = Pick<ListQuery, 'fields' | 'cursor' | 'pageSize' | 'modifiedSince'> & { readonly condition?: string };

async function selected<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { operation, fields, modifiedSince, ...rest }: Wanted & { readonly operation: string },
): Promise<Outcome<Page<Unified>>> {
  const every = await viewOf(ctx, kind.objectType);
  if (!every.ok) return every;
  const view = narrowed(every.value, fields);
  const page = await select(ctx, {
    ...rest,
    module: kind.module,
    operation: `${kind.objectType}.${operation}`,
    columns: [...(kind.columns ?? []), ...view.definitions.map(({ key }) => key)],
    ...(modifiedSince === undefined ? {} : { since: modifiedSince }),
  });
  const whole = page.ok && kind.complete !== undefined ? await kind.complete(ctx, page.value) : page;
  if (!whole.ok) return whole;
  return { ok: true, value: { ...whole.value, items: whole.value.items.map((row) => kind.read(row, view)) } };
}

async function get<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, fields }: { readonly id: RemoteId; readonly fields?: readonly FieldKey[] | undefined },
): Promise<Outcome<Unified>> {
  if (!zohoId.test(id)) return notFound();
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const got = await readMaybe(ctx, request(ctx, `${kind.objectType}.get`, `${kind.module}/${id}`), OneRow);
  if (!got.ok) return got;
  if (got.value === undefined) return notFound();
  return { ok: true, value: kind.read(got.value.data[0], narrowed(view.value, fields)) };
}

interface Edit<Changes> {
  readonly changes: Changes;
  readonly clear: readonly string[];
  /** The record to change, or none for a new one. */
  readonly id?: RemoteId;
}

/** The fields that hold a value: a new record has nothing to empty. */
const filled = (body: JsonObject): JsonObject =>
  Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));

/** Creates or changes a record, and gives its id. */
async function save<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { changes, clear, id }: Edit<Changes>,
): Promise<Outcome<RemoteId>> {
  if (id !== undefined && !zohoId.test(id)) return notFound();
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const body = kind.sent(changes, view.value, clear);
  if (!body.ok) return body;
  const target =
    id === undefined
      ? ({ ...request(ctx, `${kind.objectType}.create`, kind.module), method: 'POST', retrySafe: false } as const)
      : ({ ...request(ctx, `${kind.objectType}.update`, `${kind.module}/${id}`), method: 'PUT' } as const);
  const sent: HttpRequest = {
    ...target,
    body: { kind: 'json', value: { data: [id === undefined ? filled(body.value) : body.value] } },
  };
  const got = await ctx.http.json(sent, Written, classifyWrite);
  return got.ok ? { ok: true, value: got.value.value.data[0].details.id } : got;
}

/** Creates or changes a record, then reads it back: the answer to a write holds only its id and times. */
async function write<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  edit: Edit<Changes>,
): Promise<Outcome<Unified>> {
  const saved = await save(kind, ctx, edit);
  return saved.ok ? get(kind, ctx, { id: saved.value }) : saved;
}

async function remove(kind: { objectType: ObjectType; module: string }, ctx: CallContext, id: RemoteId) {
  if (!zohoId.test(id)) return notFound();
  const sent = { ...request(ctx, `${kind.objectType}.delete`, `${kind.module}/${id}`), method: 'DELETE' } as const;
  const done = await ctx.http.text(sent, classifyWrite);
  return done.ok ? ({ ok: true, value: undefined } as const) : done;
}

/** The deletion a row reports, or nothing when it is older than asked for. */
function deletionOf({ id, deleted_time: time }: DeletedRow, since: string): readonly DeletedRecord[] {
  const deletedAt = instantOf(time);
  return deletedAt === undefined || Date.parse(deletedAt) < Date.parse(since) ? [] : [{ id, deletedAt }];
}

/** The number of a page, which is the cursor of the endpoints that count pages. */
export const pageNumber = /^[1-9]\d{0,8}$/;

export const badPage = () => fail('validation_failed', 'This cursor did not come from this list.');

/**
 * The cursor of the page after this one, when there is one. It counts on from the page the answer says it holds, so an
 * account that answers every page with the same one gives a cursor that repeats, which core stops at.
 */
export const nextPage = (asked: string, info: Info) =>
  info?.more_records === true ? { nextCursor: String((info.page ?? Number(asked)) + 1) } : {};

/** One page of the records deleted since a time. The vendor states no order, so the cursor is the page number. */
async function listDeleted(
  { objectType, module }: { readonly objectType: ObjectType; readonly module: string },
  ctx: CallContext,
  { since, cursor = '1' }: DeletedQuery,
): Promise<Outcome<Page<DeletedRecord>>> {
  if (!pageNumber.test(cursor)) return badPage();
  const sent: HttpRequest = {
    ...request(ctx, `${objectType}.list_deleted`, `${module}/deleted`),
    headers: { 'if-modified-since': zohoTime(since) },
    query: { type: 'all', page: cursor, per_page: '200' },
  };
  const got = await readMaybe(ctx, sent, DeletedRows);
  if (!got.ok) return got;
  if (got.value === undefined) return { ok: true, value: { items: [] } };
  const { data, info } = got.value;
  return { ok: true, value: { items: data.flatMap((row) => deletionOf(row, since)), ...nextPage(cursor, info) } };
}

/** One page of the records with a phone number, from the search endpoint, which looks in every phone field. */
async function byPhone<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { phone, cursor = '1' }: { readonly phone: string; readonly cursor?: string },
): Promise<Outcome<Page<Unified>>> {
  if (!pageNumber.test(cursor)) return badPage();
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const query = { phone, page: cursor, per_page: '200' };
  const sent = { ...request(ctx, `${kind.objectType}.search`, `${kind.module}/search`), query };
  const got = await readMaybe(ctx, sent, Rows);
  if (!got.ok) return got;
  if (got.value === undefined) return { ok: true, value: { items: [] } };
  const { data, info } = got.value;
  return { ok: true, value: { items: data.map((row) => kind.read(row, view.value)), ...nextPage(cursor, info) } };
}

/** The handlers of one kind of record, with the operations named `<objectType>.<operation>`. */
export function recordHandlers<Unified, Changes>(kind: RecordKind<Unified, Changes>) {
  return {
    list: (ctx: CallContext, query: ListQuery) => selected(kind, ctx, { ...query, operation: 'list' }),
    /** The records that meet a COQL condition. */
    search: (ctx: CallContext, query: Wanted) => selected(kind, ctx, { ...query, operation: 'search' }),
    byPhone: (ctx: CallContext, query: Parameters<typeof byPhone>[2]) => byPhone(kind, ctx, query),
    get: (ctx: CallContext, id: RemoteId, fields: readonly FieldKey[] | undefined) => get(kind, ctx, { id, fields }),
    create: (ctx: CallContext, changes: Changes) => write(kind, ctx, { changes, clear: [] }),
    update: (ctx: CallContext, id: RemoteId, edit: Omit<Edit<Changes>, 'id'>) => write(kind, ctx, { ...edit, id }),
    save: (ctx: CallContext, edit: Edit<Changes>) => save(kind, ctx, edit),
    remove: (ctx: CallContext, id: RemoteId) => remove(kind, ctx, id),
    listDeleted: (ctx: CallContext, query: DeletedQuery) => listDeleted(kind, ctx, query),
  };
}
