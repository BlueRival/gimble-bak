// Reading records with COQL, Zoho CRM's query language, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/Get-Records-through-COQL-Query.html (POST /coql, select_query)
// https://www.zoho.com/crm/developer/docs/api/v8/COQL-Limitations.html (2,000 rows per call, 500 columns, at most two
// criteria in a pair of brackets, LIKE)
// How a quote inside a text is written is not stated, so no text with one is ever sent: see textCondition.
// Rows come in the order of a key, and the next page starts after the last row, so no offset limit applies.
import type { Page } from '@gimble/server';
import {
  type CallContext,
  decodeCursor,
  encodeCursor,
  fail,
  type HttpRequest,
  type Outcome,
  parseJson,
} from '@gimble/server/connector';
import { z } from 'zod';
import { rest } from './api.js';
import { classify } from './classify.js';
import { instantOf, zohoTime } from './map/time.js';
import { text } from './map/record.js';
import { type Row, Rows, zohoId } from './vendor/record.js';

const maxPage = 2000;
const maxColumns = 500;
const Position = z.strictObject({ id: z.string().regex(zohoId), at: z.iso.datetime().exactOptional() });
type Position = z.infer<typeof Position>;

/** Reads an answer that may be empty: Zoho answers 204 with no body when it has nothing to give. */
export async function readMaybe<T>(
  ctx: Pick<CallContext, 'http'>,
  request: HttpRequest,
  schema: z.ZodType<T>,
): Promise<Outcome<T | undefined>> {
  const got = await ctx.http.text(request, classify);
  if (!got.ok) return got;
  if (got.value.bodyText.trim() === '') return { ok: true, value: undefined };
  const parsed = parseJson(got.value.bodyText, schema);
  return parsed.ok ? parsed : fail('response_invalid', 'The CRM gave an answer Gimble cannot read.');
}

const unsafe = /['"\\%_]+/;

/** The condition that finds rows whose field may equal the text, or nothing when no part of it is safe to send. */
export function textCondition(field: string, value: string): string | undefined {
  if (!unsafe.test(value)) return `${field} = '${value}'`;
  return containing(field, value);
}

/** The condition that finds rows whose field holds the longest part of the text that is safe to send. */
export function containing(field: string, value: string): string | undefined {
  const [longest = ''] = value
    .split(unsafe)
    .map((part) => part.trim())
    .toSorted((a, b) => b.length - a.length);
  return longest === '' ? undefined : `${field} like '%${longest}%'`;
}

/**
 * What to read: the rows changed since a time, in the order of their changes, or the rows that meet a condition, in the
 * order of their ids.
 */
export interface Selection {
  readonly module: string;
  readonly operation: string;
  readonly columns: readonly string[];
  readonly since?: string;
  readonly condition?: string;
  readonly cursor?: string;
  readonly pageSize?: number;
}

/** The condition for the rows after a position. */
function after({ id, at }: Position): string {
  if (at === undefined) return `id > '${id}'`;
  const time = zohoTime(at);
  return `((Modified_Time > '${time}') or (Modified_Time = '${time}' and id > '${id}'))`;
}

const startOf = (since: string | undefined) =>
  since === undefined ? 'id is not null' : `Modified_Time >= '${zohoTime(since)}'`;

function whereOf({ since, condition }: Selection, from: Position | undefined): string {
  const place = from === undefined ? startOf(since) : after(from);
  return condition === undefined ? place : `(${condition}) and (${place})`;
}

function queryOf(selection: Selection, from: Position | undefined): string {
  const { module, columns, since, pageSize = 200 } = selection;
  const names = [...new Set(['id', 'Modified_Time', ...columns])].slice(0, maxColumns).join(', ');
  const order = since === undefined ? 'id' : 'Modified_Time, id';
  const limit = String(Math.min(pageSize, maxPage));
  return `select ${names} from ${module} where ${whereOf(selection, from)} order by ${order} limit ${limit}`;
}

function positionOf(row: Row, since: string | undefined): Position {
  const at = since === undefined ? undefined : instantOf(text(row, 'Modified_Time'));
  return { id: row.id, ...(at === undefined ? {} : { at }) };
}

function pageOf({ data, info }: Rows, since: string | undefined): Page<Row> {
  const last = data.at(-1);
  if (info?.more_records !== true || last === undefined) return { items: data };
  return { items: data, nextCursor: encodeCursor(positionOf(last, since)) };
}

/** One page of the rows a selection finds. */
export async function select(ctx: CallContext, selection: Selection): Promise<Outcome<Page<Row>>> {
  const { operation, since, cursor } = selection;
  const from = cursor === undefined ? undefined : decodeCursor(cursor, Position);
  if (from?.ok === false) return from;
  const request: HttpRequest = {
    method: 'POST',
    url: rest(ctx.credentials, 'coql'),
    operation,
    retrySafe: true,
    auth: 'grant',
    body: { kind: 'json', value: { select_query: queryOf(selection, from?.value) } },
  };
  const got = await readMaybe(ctx, request, Rows);
  if (!got.ok) return got;
  return { ok: true, value: got.value === undefined ? { items: [] } : pageOf(got.value, since) };
}
