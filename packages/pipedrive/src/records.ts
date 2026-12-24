// The handlers every version 2 record type shares: list, get, create, update, delete and the read of search hits.
// Written from https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST /organizations and /persons:
// limit up to 500, cursor, updated_since in whole seconds, sort_by, ids up to 100; GET, PATCH, DELETE
// /organizations/{id} and /persons/{id}).
import type {
  CustomFields,
  FieldKey,
  Instant,
  JsonObject,
  ListQuery,
  ObjectType,
  Page,
  RemoteId,
} from '@gimble/server';
import { type CallContext, fail, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { v2 } from './api.js';
import { classify, messages } from './classify.js';
import type { View } from './map/record.js';
import { NextCursor } from './vendor/value.js';

/** One kind of version 2 record: where it lives and how it becomes a unified record and back. */
export interface RecordKind<Raw, Unified, Changes> {
  readonly objectType: ObjectType;
  /** The path of its endpoints under /api/v2, such as `persons`. */
  readonly path: string;
  readonly schema: z.ZodType<Raw>;
  readonly read: (raw: Raw, view: View) => Unified;
  readonly sent: (changes: Changes, view: View, clear: readonly string[]) => Outcome<JsonObject>;
  /** The body of a create, when it differs from that of an update. */
  readonly sentNew?: (changes: Changes, view: View, clear: readonly string[]) => Outcome<JsonObject>;
}

/** A record as Pipedrive holds it. */
interface Deletable {
  readonly is_deleted?: boolean | null | undefined;
}

export interface Readable {
  readonly customFields: CustomFields;
  readonly updatedAt?: Instant;
}

/** The most records on one page of a list. */
const maxPage = 500;
export const numeric = /^\d+$/;

export function request(ctx: CallContext, operation: string, path: string): HttpRequest {
  return { method: 'GET', url: v2(ctx.credentials, path), operation, retrySafe: true, auth: 'grant' };
}

export async function viewOf(ctx: CallContext, objectType: ObjectType): Promise<Outcome<View>> {
  const definitions = await ctx.fields.definitions(objectType);
  if (!definitions.ok) return definitions;
  const settings = await ctx.fields.settings();
  if (!settings.ok) return settings;
  return { ok: true, value: { definitions: definitions.value, settings: settings.value } };
}

/** Reads records with only the custom fields asked for (all when absent). */
export function reader<Raw, Unified extends Readable>(
  read: (raw: Raw, view: View) => Unified,
  view: View,
  wanted: readonly FieldKey[] | undefined,
) {
  return (raw: Raw): Unified => {
    const record = read(raw, view);
    if (wanted === undefined) return record;
    const kept = new Set<string>(wanted);
    const fields = Object.entries(record.customFields).filter(([key]) => kept.has(key));
    return { ...record, customFields: Object.fromEntries(fields) };
  };
}

export const nextOf = (cursor: string | null | undefined) => (cursor ? { nextCursor: cursor } : {});

/** The query of a list. Changes come oldest first from the start of the second, as the filter takes whole seconds. */
export function listQuery({ modifiedSince, cursor, pageSize }: ListQuery): Readonly<Record<string, string>> {
  return {
    limit: String(Math.min(pageSize ?? 100, maxPage)),
    sort_by: modifiedSince === undefined ? 'id' : 'update_time',
    sort_direction: 'asc',
    ...(modifiedSince === undefined ? {} : { updated_since: `${modifiedSince.slice(0, 19)}Z` }),
    ...(cursor === undefined ? {} : { cursor }),
  };
}

/** False for a record changed before `since`, which the whole-second filter lets through. */
export const changedSince = (since: string | undefined) => (record: Readable) =>
  since === undefined || record.updatedAt === undefined || Date.parse(record.updatedAt) >= Date.parse(since);

export const oneOf = <Raw>(schema: z.ZodType<Raw>) => z.looseObject({ data: schema });
export const pageOf = <Raw>(schema: z.ZodType<Raw>) =>
  z.looseObject({ data: z.array(schema).nullable(), additional_data: NextCursor });

/** A kind with its response schemas built once. */
interface Bound<Raw, Unified, Changes> {
  readonly kind: RecordKind<Raw, Unified, Changes>;
  readonly one: ReturnType<typeof oneOf<Raw>>;
  readonly page: ReturnType<typeof pageOf<Raw>>;
}

async function list<Raw, Unified extends Readable, Changes>(
  { kind, page }: Bound<Raw, Unified, Changes>,
  ctx: CallContext,
  query: ListQuery,
): Promise<Outcome<Page<Unified>>> {
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const got = await ctx.http.json(
    { ...request(ctx, `${kind.objectType}.list`, kind.path), query: listQuery(query) },
    page,
    classify,
  );
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  const items = (data ?? []).map(reader(kind.read, view.value, query.fields)).filter(changedSince(query.modifiedSince));
  return { ok: true, value: { items, ...nextOf(more?.next_cursor) } };
}

async function get<Raw extends Deletable, Unified extends Readable, Changes>(
  { kind, one }: Bound<Raw, Unified, Changes>,
  ctx: CallContext,
  { id, fields }: { readonly id: RemoteId; readonly fields: readonly FieldKey[] | undefined },
): Promise<Outcome<Unified>> {
  if (numeric.exec(id) === null) return fail('not_found', messages[404]);
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const got = await ctx.http.json(request(ctx, `${kind.objectType}.get`, `${kind.path}/${id}`), one, classify);
  if (!got.ok) return got;
  const { data } = got.value.value;
  // Pipedrive still returns a record in the 30 days after it was deleted.
  if (data.is_deleted === true) return fail('not_found', messages[404]);
  return { ok: true, value: reader(kind.read, view.value, fields)(data) };
}

interface Edit<Changes> {
  readonly sent: HttpRequest;
  readonly creating: boolean;
  readonly changes: Changes;
  readonly clear: readonly string[];
}

/** Sends a create or an update, and reads back the record Pipedrive returns. */
async function write<Raw, Unified, Changes>(
  { kind, one }: Bound<Raw, Unified, Changes>,
  ctx: CallContext,
  { sent, creating, changes, clear }: Edit<Changes>,
): Promise<Outcome<Unified>> {
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const body = ((creating ? kind.sentNew : undefined) ?? kind.sent)(changes, view.value, clear);
  if (!body.ok) return body;
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value: body.value } }, one, classify);
  return got.ok ? { ok: true, value: kind.read(got.value.value.data, view.value) } : got;
}

async function remove<Raw, Unified, Changes>(
  { kind }: Bound<Raw, Unified, Changes>,
  ctx: CallContext,
  id: RemoteId,
): Promise<Outcome<void>> {
  if (numeric.exec(id) === null) return fail('not_found', messages[404]);
  const done = await ctx.http.text(
    { ...request(ctx, `${kind.objectType}.delete`, `${kind.path}/${id}`), method: 'DELETE' },
    classify,
  );
  return done.ok ? { ok: true, value: undefined } : done;
}

/** The records with the ids a search found, in one list call: a search page holds at most 100, as `ids` does. */
async function found<Raw, Unified extends Readable, Changes>(
  { kind, page }: Bound<Raw, Unified, Changes>,
  ctx: CallContext,
  { ids, next }: { readonly ids: readonly string[]; readonly next: { readonly nextCursor?: string } },
): Promise<Outcome<Page<Unified>>> {
  if (ids.length === 0) return { ok: true, value: { items: [], ...next } };
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const sent = { ...request(ctx, `${kind.objectType}.list`, kind.path), query: { ids: ids.join(',') } };
  const got = await ctx.http.json(sent, page, classify);
  if (!got.ok) return got;
  return {
    ok: true,
    value: { items: (got.value.value.data ?? []).map(reader(kind.read, view.value, undefined)), ...next },
  };
}

/** The handlers of one kind of record, with the operations named `<objectType>.<operation>`. */
export function recordHandlers<Raw extends Deletable, Unified extends Readable, Changes>(
  kind: RecordKind<Raw, Unified, Changes>,
) {
  const bound = { kind, one: oneOf(kind.schema), page: pageOf(kind.schema) };
  return {
    list: (ctx: CallContext, query: ListQuery) => list(bound, ctx, query),
    get: (ctx: CallContext, id: RemoteId, fields: readonly FieldKey[] | undefined) => get(bound, ctx, { id, fields }),
    create: (ctx: CallContext, changes: Changes) => {
      const create = request(ctx, `${kind.objectType}.create`, kind.path);
      const sent = { ...create, method: 'POST', retrySafe: false } as const;
      return write(bound, ctx, { sent, creating: true, changes, clear: [] });
    },
    update: (
      ctx: CallContext,
      id: RemoteId,
      edit: { readonly changes: Changes; readonly clear: readonly string[] },
    ) => {
      if (numeric.exec(id) === null) return Promise.resolve(fail('not_found', messages[404]));
      return write(bound, ctx, {
        ...edit,
        creating: false,
        sent: { ...request(ctx, `${kind.objectType}.update`, `${kind.path}/${id}`), method: 'PATCH' },
      });
    },
    remove: (ctx: CallContext, id: RemoteId) => remove(bound, ctx, id),
    found: (ctx: CallContext, hits: Parameters<typeof found>[2]) => found(bound, ctx, hits),
  };
}
