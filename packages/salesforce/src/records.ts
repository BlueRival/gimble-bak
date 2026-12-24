// The handlers every Salesforce record object shares: list, get, create, update and delete. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_query.htm (list and get with SOQL; a
// get is a query on the id, so that it reads the same columns as a list, related fields included)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_create.htm (POST
// sobjects/{object}/, which answers with the new id)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_update_fields.htm (PATCH
// sobjects/{object}/{id}, which answers with no body)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_delete_record.htm (DELETE
// sobjects/{object}/{id}, which answers with no body)
// Deleted records are read from the delete log of the object (deleted.ts).
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (SystemModstamp misses some changes, so modified-since is best effort)
// A search is a query with the object's condition, such as one on the name (company.ts).
// A write that comes with other writes, such as a deal with its contact roles, is one composite call (composite.ts).
import type { FieldKey, JsonObject, ListQuery, ObjectType, Page, RemoteId } from '@gimble/server';
import { type CallContext, type DeletedQuery, fail, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { rest, restPath, salesforceId } from './api.js';
import { classify, messages } from './classify.js';
import { CompositeCreated, compositeRequest, recordReference, type Subrequest } from './composite.js';
import { deletedPage } from './deleted.js';
import type { View } from './map/record.js';
import { soqlTime } from './map/time.js';
import { queryFirst, queryPage, read } from './query.js';
import { Created, SObject } from './vendor/sobject.js';

/** One kind of record: the object that holds it and how it becomes a unified record and back. */
export interface RecordKind<Unified, Changes> {
  readonly objectType: ObjectType;
  /** The API name of the object, such as `Account`. */
  readonly sobject: string;
  readonly read: (record: SObject, view: View) => Unified;
  readonly sent: (changes: Changes, view: View, clear: readonly string[]) => Outcome<JsonObject>;
  /** The columns to query, from the fields to read, when they differ: such as a field that is not a column. */
  readonly columns?: (fields: readonly string[]) => readonly string[];
  /** The SOQL condition a row of the object meets to be one of these records, when not every row is. */
  readonly where?: string;
  /** The column that names the record a deleted record was merged into, when the object can be merged. */
  readonly mergeColumn?: string;
}

async function viewOf(ctx: CallContext, objectType: ObjectType): Promise<Outcome<View>> {
  const definitions = await ctx.fields.definitions(objectType);
  if (!definitions.ok) return definitions;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  return { ok: true, value: { definitions: definitions.value, settings: settings.value } };
}

/**
 * The fields to read: every field the org has that Gimble can read, with only the custom fields asked for when
 * `wanted` names some. A field that backs a unified field is always read.
 */
function columnsOf({ definitions }: View, wanted: readonly FieldKey[] | undefined): readonly string[] {
  const kept = definitions.filter(
    ({ key, type, unifiedField }) =>
      type !== 'unsupported' && (unifiedField !== undefined || wanted === undefined || wanted.includes(key)),
  );
  return ['Id', ...kept.map(({ key }) => key).filter((key) => key !== 'Id')];
}

const notFound = () => fail('not_found', messages[404]);

function selectOf<Unified, Changes>(
  { sobject, columns = (fields) => fields }: RecordKind<Unified, Changes>,
  view: View,
  wanted: readonly FieldKey[] | undefined,
): string {
  return `SELECT ${columns(columnsOf(view, wanted)).join(', ')} FROM ${sobject}`;
}

/** The conditions joined into a WHERE clause, or nothing when there are none. */
function whereOf(conditions: readonly (string | undefined)[]): string {
  const kept = conditions.filter((condition) => condition !== undefined);
  return kept.length === 0 ? '' : ` WHERE ${kept.join(' AND ')}`;
}

/** What a paged query reads: the rows that meet the condition, from the cursor on. */
interface Selection {
  readonly operation: string;
  readonly condition: string | undefined;
  readonly fields?: readonly FieldKey[];
  readonly cursor?: string;
}

async function selected<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { operation, condition, fields, cursor }: Selection,
): Promise<Outcome<Page<Unified>>> {
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const page = {
    operation,
    soql: `${selectOf(kind, view.value, fields)}${whereOf([kind.where, condition])} ORDER BY Id`,
    ...(cursor === undefined ? {} : { cursor }),
  };
  return queryPage(ctx, page, { schema: SObject, map: (record) => kind.read(record, view.value) });
}

function list<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { modifiedSince, fields, cursor }: ListQuery,
): Promise<Outcome<Page<Unified>>> {
  return selected(kind, ctx, {
    operation: `${kind.objectType}.list`,
    condition: modifiedSince === undefined ? undefined : `SystemModstamp >= ${soqlTime(modifiedSince)}`,
    ...(fields === undefined ? {} : { fields }),
    ...(cursor === undefined ? {} : { cursor }),
  });
}

/** The address of one record, or of the object when there is no id. */
const recordUrl = (ctx: CallContext, sobject: string, id?: RemoteId) =>
  rest(ctx.credentials, id === undefined ? `sobjects/${sobject}` : `sobjects/${sobject}/${id}`);

async function readBack<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, view, wanted }: { readonly id: RemoteId; readonly view: View; readonly wanted?: readonly FieldKey[] },
): Promise<Outcome<Unified>> {
  // The id is a Salesforce id: get and update check it, and a create's answer is parsed with the same pattern.
  const soql = `${selectOf(kind, view, wanted)}${whereOf([`Id = '${id}'`, kind.where])}`;
  const got = await queryFirst(ctx, { operation: `${kind.objectType}.get`, soql }, SObject);
  if (!got.ok) return got;
  return got.value === undefined ? notFound() : { ok: true, value: kind.read(got.value, view) };
}

async function get<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, fields }: { readonly id: RemoteId; readonly fields: readonly FieldKey[] | undefined },
): Promise<Outcome<Unified>> {
  if (salesforceId.exec(id) === null) return notFound();
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  return readBack(kind, ctx, { id, view: view.value, ...(fields === undefined ? {} : { wanted: fields }) });
}

const sending = (request: HttpRequest, body: JsonObject): HttpRequest => ({
  ...request,
  body: { kind: 'json', value: body },
});

/** The object a write goes to. */
type Target = Readonly<{ objectType: ObjectType; sobject: string }>;

/** The writes of a record that come after its own, in the same call. */
type Alongside = readonly Subrequest[];

/** Creates the record, in one composite call with the writes alongside when there are any, and gives its id. */
async function created(
  { objectType, sobject }: Target,
  ctx: CallContext,
  { body, alongside }: { readonly body: JsonObject; readonly alongside: Alongside },
): Promise<Outcome<RemoteId>> {
  const operation = `${objectType}.create`;
  if (alongside.length > 0) {
    const first: Subrequest = {
      method: 'POST',
      url: restPath(`sobjects/${sobject}`),
      referenceId: recordReference,
      body,
    };
    const made = await ctx.http.json(
      compositeRequest(ctx, operation, [first, ...alongside]),
      CompositeCreated,
      classify,
    );
    return made.ok ? { ok: true, value: made.value.value.compositeResponse[0].body.id } : made;
  }
  const request = { ...read(recordUrl(ctx, sobject), operation), method: 'POST', retrySafe: false } as const;
  const made = await ctx.http.json(sending(request, body), Created, classify);
  return made.ok ? { ok: true, value: made.value.value.id } : made;
}

async function create<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { changes, alongside }: { readonly changes: Changes; readonly alongside: Alongside },
): Promise<Outcome<Unified>> {
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const body = kind.sent(changes, view.value, []);
  if (!body.ok) return body;
  const made = await created(kind, ctx, { body: body.value, alongside });
  if (!made.ok) return made;
  return readBack(kind, ctx, { id: made.value, view: view.value });
}

const Row = z.looseObject({ Id: z.string() });

/**
 * Whether the record with this id is one of these records, checked only when not every row of the object is: so that
 * a change or a delete never reaches a row of another kind.
 */
async function isOne<Unified, Changes>(
  { objectType, sobject, where }: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, operation }: { readonly id: RemoteId; readonly operation: string },
): Promise<Outcome<void>> {
  if (where === undefined) return { ok: true, value: undefined };
  const soql = `SELECT Id FROM ${sobject}${whereOf([`Id = '${id}'`, where])}`;
  const got = await queryFirst(ctx, { operation: `${objectType}.${operation}`, soql }, Row);
  if (!got.ok) return got;
  return got.value === undefined ? notFound() : { ok: true, value: undefined };
}

interface Edit<Changes> {
  readonly changes: Changes;
  readonly clear: readonly string[];
  /** Writes to send with the change, in the same call. */
  readonly alongside?: Alongside;
}

/**
 * Changes the record, in one composite call with the writes alongside when there are any. There the record's own
 * change is left out when it changes no field.
 */
async function changed(
  { objectType, sobject }: Target,
  ctx: CallContext,
  { id, body, alongside }: { readonly id: RemoteId; readonly body: JsonObject; readonly alongside: Alongside },
): Promise<Outcome<void>> {
  const operation = `${objectType}.update`;
  const own: Subrequest = {
    method: 'PATCH',
    url: restPath(`sobjects/${sobject}/${id}`),
    referenceId: recordReference,
    body,
  };
  const request =
    alongside.length > 0
      ? compositeRequest(ctx, operation, [...(Object.keys(body).length > 0 ? [own] : []), ...alongside])
      : sending({ ...read(recordUrl(ctx, sobject, id), operation), method: 'PATCH' }, body);
  const done = await ctx.http.text(request, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

async function update<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  { id, changes, clear, alongside = [] }: Edit<Changes> & { readonly id: RemoteId },
): Promise<Outcome<Unified>> {
  if (salesforceId.exec(id) === null) return notFound();
  const one = await isOne(kind, ctx, { id, operation: 'update' });
  if (!one.ok) return one;
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const body = kind.sent(changes, view.value, clear);
  if (!body.ok) return body;
  const done = await changed(kind, ctx, { id, body: body.value, alongside });
  if (!done.ok) return done;
  return readBack(kind, ctx, { id, view: view.value });
}

async function remove<Unified, Changes>(
  kind: RecordKind<Unified, Changes>,
  ctx: CallContext,
  id: RemoteId,
): Promise<Outcome<void>> {
  if (salesforceId.exec(id) === null) return notFound();
  const one = await isOne(kind, ctx, { id, operation: 'delete' });
  if (!one.ok) return one;
  const request = { ...read(recordUrl(ctx, kind.sobject, id), `${kind.objectType}.delete`), method: 'DELETE' } as const;
  const done = await ctx.http.text(request, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

/** The handlers of one kind of record, with the operations named `<objectType>.<operation>`. */
export function recordHandlers<Unified, Changes>(kind: RecordKind<Unified, Changes>) {
  return {
    list: (ctx: CallContext, query: ListQuery) => list(kind, ctx, query),
    /** The records that meet a SOQL condition, read from the cursor on. */
    search: (ctx: CallContext, { condition, cursor }: { readonly condition: string; readonly cursor?: string }) =>
      selected(kind, ctx, {
        operation: `${kind.objectType}.search`,
        condition,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    get: (ctx: CallContext, id: RemoteId, fields: readonly FieldKey[] | undefined) => get(kind, ctx, { id, fields }),
    create: (ctx: CallContext, changes: Changes, alongside: Alongside = []) =>
      create(kind, ctx, { changes, alongside }),
    update: (ctx: CallContext, id: RemoteId, edit: Edit<Changes>) => update(kind, ctx, { id, ...edit }),
    remove: (ctx: CallContext, id: RemoteId) => remove(kind, ctx, id),
    listDeleted: (ctx: CallContext, query: DeletedQuery) => deletedPage(kind, ctx, query),
  };
}
