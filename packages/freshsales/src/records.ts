// The handlers every kind of record shares, written from these sections of https://developers.freshworks.com/crm/api/:
// #create_contact (POST /contacts), #contacts (GET /contacts/{id}?include=), #update_a_contact (PUT /contacts/{id}) and
// #delete_a_contact (DELETE /contacts/{id})
// The answer to a write leaves out the related records, so the record is read again after one.
import type { FieldKey, JsonObject, ListQuery, ObjectType, Page, RemoteId } from '@gimble/server';
import { type CallContext, fail, type Outcome } from '@gimble/server/connector';
import { classify } from './classify.js';
import type { Edit, View } from './map/record.js';
import type { Lister } from './pages.js';
import { answerOf, notFound, request, sending } from './request.js';
import { type Body, numeric, oneOf, type Row } from './vendor/record.js';

/** One kind of record: where it lives and how it becomes a unified record and back. */
export interface RecordKind<Unified, Changes> {
  readonly objectType: ObjectType;
  /** The name of the records in addresses and lists, such as `contacts`, and of one record, such as `contact`. */
  readonly path: string;
  readonly name: string;
  /** The related records to read with one record, and with a list. */
  readonly include: string;
  readonly listInclude?: string;
  readonly lister: Lister;
  /** The fields a listed record must have. One that lacks any is read on its own, since a list may leave fields out. */
  readonly needs: readonly string[];
  /** Puts what comes beside a record into it. A list gives no `body` when it cannot say whose the records are. */
  readonly join?: (row: Row, body: Body | undefined) => Row;
  readonly joinsLists?: true;
  /** The unified record, or undefined when the record does not say enough for one. */
  readonly read: (row: Row, view: View) => Unified | undefined;
  readonly sent: (changes: Changes, view: View, edit: Edit) => Outcome<JsonObject>;
  /** Whether an update has to know the record as it is. */
  readonly needsCurrent?: (changes: Changes) => boolean;
  /** False for a kind that has no field definitions. */
  readonly fields?: false;
}

type AnyKind = Omit<RecordKind<never, never>, 'read' | 'sent' | 'needsCurrent'>;

async function viewOf(
  ctx: CallContext,
  { objectType, fields }: AnyKind,
  wanted?: readonly FieldKey[],
): Promise<Outcome<View>> {
  if (fields === false) return { ok: true, value: { definitions: [], settings: {} } };
  const found = await ctx.fields.definitions(objectType);
  if (!found.ok) return found;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  const definitions = found.value.filter(
    ({ key, unifiedField }) => unifiedField !== undefined || wanted === undefined || wanted.includes(key),
  );
  return { ok: true, value: { definitions, settings: settings.value } };
}

const unreadable = () =>
  fail(
    'response_invalid',
    'The CRM sent a record without a value it needs, or closed in a stage named neither won nor lost.',
  );

function converted<Unified>(
  { read }: Pick<RecordKind<Unified, never>, 'read'>,
  rows: readonly Row[],
  view: View,
): Outcome<readonly Unified[]> {
  const items = rows.map((row) => read(row, view));
  const kept = items.filter((item) => item !== undefined);
  return kept.length === items.length ? { ok: true, value: kept } : unreadable();
}

/** Whether a record was deleted: it can still be read for as long as it can be restored. */
const isGone = (row: Row) => row['is_deleted'] === true;

/** Reads one record with its related records. */
async function rowOf(
  ctx: CallContext,
  kind: AnyKind,
  target: { id: string; operation: string },
): Promise<Outcome<Row>> {
  const sent = request(ctx, `${kind.objectType}.${target.operation}`, `${kind.path}/${target.id}`);
  const query = kind.include === '' ? {} : { query: { include: kind.include } };
  const got = await answerOf(ctx, { ...sent, ...query }, oneOf(kind.name));
  if (!got.ok) return got;
  const { row, body } = got.value;
  if (isGone(row)) return notFound();
  return { ok: true, value: kind.join === undefined ? row : kind.join(row, body) };
}

const isWhole = ({ needs }: AnyKind, row: Row) =>
  row['partial'] !== true && needs.every((key) => Object.hasOwn(row, key) && row[key] !== undefined);

/** The records of a list, with each one that lacks a field read on its own. One deleted in the meantime is left out. */
async function completed(
  ctx: CallContext,
  kind: AnyKind,
  { rows, body, operation }: { rows: readonly Row[]; body: Body; operation: string },
): Promise<Outcome<readonly Row[]>> {
  const beside = kind.joinsLists === true ? body : undefined;
  const joined = rows.map((row) => (kind.join === undefined ? row : kind.join(row, beside)));
  const read = await Promise.all(
    joined.map(async (row): Promise<Outcome<Row>> => {
      if (isGone(row)) return notFound();
      return isWhole(kind, row) ? { ok: true, value: row } : rowOf(ctx, kind, { id: row.id, operation });
    }),
  );
  const failed = read.find((each) => !each.ok && each.error.code !== 'not_found');
  if (failed !== undefined && !failed.ok) return failed;
  return { ok: true, value: read.flatMap((each) => (each.ok ? [each.value] : [])) };
}

async function list<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  query: ListQuery,
): Promise<Outcome<Page<Unified>>> {
  const { path, include, listInclude, objectType } = kind;
  const listed = { path, include: listInclude ?? include, operation: `${objectType}.list` };
  const page = await kind.lister(ctx, listed, query);
  if (!page.ok) return page;
  const { rows, body, ...next } = page.value;
  const items = await unifiedOf(kind, ctx, { rows, body, operation: 'list', fields: query.fields });
  return items.ok ? { ok: true, value: { items: items.value, ...next } } : items;
}

/** What to make unified records of: rows, the answer they came in, and the custom fields asked for. */
interface Raw {
  readonly rows: readonly Row[];
  readonly body: Body;
  readonly operation: string;
  readonly fields?: readonly FieldKey[] | undefined;
}

async function unifiedOf<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  raw: Raw,
): Promise<Outcome<readonly Unified[]>> {
  const view = await viewOf(ctx, kind, raw.fields);
  if (!view.ok) return view;
  const rows = await completed(ctx, kind, raw);
  return rows.ok ? converted(kind, rows.value, view.value) : rows;
}

async function get<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, operation, fields }: { id: RemoteId; operation: string; fields?: readonly FieldKey[] | undefined },
): Promise<Outcome<Unified>> {
  if (!numeric.test(id)) return notFound();
  const view = await viewOf(ctx, kind, fields);
  if (!view.ok) return view;
  const row = await rowOf(ctx, kind, { id, operation });
  if (!row.ok) return row;
  const read = kind.read(row.value, view.value);
  return read === undefined ? unreadable() : { ok: true, value: read };
}

/** The fields that hold a value: a new record has nothing to empty. */
const filled = (body: JsonObject): JsonObject =>
  Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));

async function create<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  changes: Changes,
): Promise<Outcome<Unified>> {
  const view = await viewOf(ctx, kind);
  if (!view.ok) return view;
  const { objectType, path, name } = kind;
  const body = kind.sent(changes, view.value, { clear: [] });
  if (!body.ok) return body;
  const sent = sending(request(ctx, `${objectType}.create`, path), 'POST', { [name]: filled(body.value) });
  const made = await answerOf(ctx, sent, oneOf(name));
  if (!made.ok) return made;
  const { id } = made.value.row;
  const read = await get(kind, ctx, { id, operation: 'create' });
  return read.ok ? read : { ...read, error: { ...read.error, partial: [{ objectType, id }] } };
}

/** What an update asks for. */
export interface Change<Changes> {
  readonly changes: Changes;
  readonly options: { readonly clear?: readonly string[] };
}

async function editOf<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, changes, options }: Change<Changes> & { readonly id: RemoteId },
): Promise<Outcome<Edit>> {
  const clear = options.clear ?? [];
  if (kind.needsCurrent?.(changes) !== true) return { ok: true, value: { clear } };
  const current = await rowOf(ctx, kind, { id, operation: 'update' });
  return current.ok ? { ok: true, value: { clear, current: current.value } } : current;
}

async function update<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  change: Change<Changes> & { readonly id: RemoteId },
): Promise<Outcome<Unified>> {
  const { id, changes } = change;
  if (!numeric.test(id)) return notFound();
  const view = await viewOf(ctx, kind);
  if (!view.ok) return view;
  const edit = await editOf(kind, ctx, change);
  if (!edit.ok) return edit;
  const body = kind.sent(changes, view.value, edit.value);
  if (!body.ok) return body;
  const target = request(ctx, `${kind.objectType}.update`, `${kind.path}/${id}`);
  if (Object.keys(body.value).length > 0) {
    const done = await ctx.http.text(sending(target, 'PUT', { [kind.name]: body.value }), classify);
    if (!done.ok) return done;
  }
  return get(kind, ctx, { id, operation: 'update' });
}

/** Deletes a record of any kind. */
export async function remove(
  ctx: CallContext,
  { objectType, path }: Pick<AnyKind, 'objectType' | 'path'>,
  id: RemoteId,
): Promise<Outcome<void>> {
  if (!numeric.test(id)) return notFound();
  const target = request(ctx, `${objectType}.delete`, `${path}/${id}`);
  const done = await ctx.http.text({ ...target, method: 'DELETE' }, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

/** The handlers of one kind of record, with the operations named `<objectType>.<operation>`. */
export function recordHandlers<Unified, Changes>(kind: RecordKind<Unified, Changes>) {
  return {
    list: (ctx: CallContext, query: ListQuery) => list(kind, ctx, query),
    get: (ctx: CallContext, id: RemoteId, { fields }: { readonly fields?: readonly FieldKey[] }) =>
      get(kind, ctx, { id, operation: 'get', fields }),
    create: (ctx: CallContext, changes: Changes) => create(kind, ctx, changes),
    update: (ctx: CallContext, id: RemoteId, change: Change<Changes>) => update(kind, ctx, { ...change, id }),
    delete: (ctx: CallContext, id: RemoteId) => remove(ctx, kind, id),
    /** The unified records of rows a search found. */
    found: (ctx: CallContext, rows: readonly Row[]) => unifiedOf(kind, ctx, { rows, body: {}, operation: 'search' }),
  };
}
