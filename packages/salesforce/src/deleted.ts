// Deleted records, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_getdeleted.htm (GET
// sobjects/{object}/deleted/?start=&end=: every record of the object deleted in that time, in one answer, at most 15
// days back; the seconds of start and end are ignored, and start comes before end; earliestDateAvailable is the
// newest deletion the log no longer holds)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_queryall.htm (queryAll reads
// deleted records while the recycle bin holds them)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ page
// sforce_api_objects_account.htm (MasterRecordId: the record a deleted record was merged into; contacts and leads
// have it too)
// The log has no pages and no order, so it is read whole for each page and sorted by time and id, and the cursor is
// the last deletion given. The log covers every row of the object, so for an object that holds several kinds of
// record the recycle bin says which rows are of this kind. A row the bin no longer holds is kept: a deletion left out
// could never be learned of.
import { type DeletedRecord, Instant, type ObjectType, type Page, RemoteId } from '@gimble/server';
import { type CallContext, type DeletedQuery, fail, type Outcome } from '@gimble/server/connector';
import { rest } from './api.js';
import { classify } from './classify.js';
import { text } from './map/record.js';
import { instantOf, soqlTime } from './map/time.js';
import { foreignCursor, queryEvery, read } from './query.js';
import { DeleteLog } from './vendor/deleted.js';
import { SObject } from './vendor/sobject.js';

/** The object whose deleted records are read. */
export interface DeletedKind {
  readonly objectType: ObjectType;
  readonly sobject: string;
  /** The SOQL condition a row of the object meets to be one of these records, when not every row is. */
  readonly where?: string;
  /** The column that names the record a deleted record was merged into, when the object can be merged. */
  readonly mergeColumn?: string;
}

interface Deletion {
  readonly id: RemoteId;
  readonly deletedAt: Instant;
}

interface Position {
  readonly at: number;
  readonly id: string;
}

/** The most deleted records on one page: their ids go into one query. */
const pageSize = 200;
const minuteMs = 60_000;
const cursorPattern = /^(\d+)-([A-Za-z0-9]{15,18})$/u;
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });

const positionOf = ({ id, deletedAt }: Deletion): Position => ({ at: Date.parse(deletedAt), id });
const before = (a: Position, b: Position) => a.at < b.at || (a.at === b.at && a.id < b.id);

/** The deletion the cursor names, after which the page starts. */
function afterOf(cursor: string | undefined): Outcome<Position | undefined> {
  if (cursor === undefined) return ok(undefined);
  const [, at, id] = cursorPattern.exec(cursor) ?? [];
  return at === undefined || id === undefined ? foreignCursor() : ok({ at: Number(at), id });
}

/** The delete log of the object from `since` to the start of the next minute, so that this minute is in it. */
async function logOf({ objectType, sobject }: DeletedKind, ctx: CallContext, since: Instant) {
  const end = Instant.parse(new Date((Math.floor(ctx.clock.now() / minuteMs) + 1) * minuteMs).toISOString());
  const url = rest(ctx.credentials, `sobjects/${sobject}/deleted/`);
  const query = { start: soqlTime(since), end: soqlTime(end) };
  const got = await ctx.http.json({ ...read(url, `${objectType}.list_deleted`), query }, DeleteLog, classify);
  return got.ok ? ok(got.value.value) : got;
}

/** A refusal when the log no longer holds every deletion since `since`. */
function complete({ earliestDateAvailable }: DeleteLog, since: Instant): Outcome<void> {
  const from = instantOf(earliestDateAvailable);
  if (from === undefined || Date.parse(from) <= Date.parse(since)) return ok(undefined);
  return fail('validation_failed', `Deleted records are listed from ${from} on only. Ask for those deleted since.`, {
    issues: [{ path: 'since', message: `Use ${from} or later.` }],
  });
}

/** The deletions from `since` on and after the cursor, oldest first. */
function ordered(log: DeleteLog, since: Instant, after: Position | undefined): readonly Deletion[] {
  const from = Date.parse(since);
  return log.deletedRecords
    .map(({ id, deletedDate }) => ({ id, deletedAt: deletedDate }))
    .filter((deletion) => {
      const position = positionOf(deletion);
      return position.at >= from && (after === undefined || before(after, position));
    })
    .toSorted((a, b) => (before(positionOf(a), positionOf(b)) ? -1 : 1));
}

/** A query of the rows with some ids, deleted or not. */
interface BinQuery {
  readonly ids: string;
  /** The condition the rows also meet. */
  readonly where?: string;
}

/** The rows with these ids, deleted or not, that meet `where`, keyed by id. */
async function binRows(kind: DeletedKind, ctx: CallContext, { ids, where }: BinQuery) {
  const columns = ['Id', ...(kind.mergeColumn === undefined ? [] : [kind.mergeColumn])].join(', ');
  const condition = where === undefined ? '' : ` AND ${where}`;
  const soql = `SELECT ${columns} FROM ${kind.sobject} WHERE Id IN ${ids}${condition}`;
  const operation = `${kind.objectType}.list_deleted`;
  const got = await queryEvery(ctx, { operation, soql, what: 'deleted records', resource: 'queryAll' }, SObject);
  return got.ok ? ok(new Map(got.value.map((row) => [row.Id, row]))) : got;
}

/** The rows with these ids, and whether an id is of this kind: every id is unless the object holds several. */
async function kindTest(kind: DeletedKind, ctx: CallContext, ids: string) {
  const bin = await binRows(kind, ctx, { ids });
  if (!bin.ok || kind.where === undefined) return bin.ok ? ok({ bin: bin.value, keep: () => true }) : bin;
  const matching = await binRows(kind, ctx, { ids, where: kind.where });
  if (!matching.ok) return matching;
  return ok({ bin: bin.value, keep: (id: string) => !bin.value.has(id) || matching.value.has(id) });
}

function recordOf(deletion: Deletion, row: SObject | undefined, column: string | undefined): DeletedRecord {
  const merged = RemoteId.safeParse(row === undefined || column === undefined ? undefined : text(row, column));
  return merged.success ? { ...deletion, mergedInto: merged.data } : deletion;
}

/** The deleted records of the deletions, with what they were merged into, of this kind only. */
async function recordsOf(kind: DeletedKind, ctx: CallContext, deletions: readonly Deletion[]) {
  if (deletions.length === 0 || (kind.where === undefined && kind.mergeColumn === undefined)) return ok(deletions);
  const ids = `(${deletions.map(({ id }) => `'${id}'`).join(', ')})`;
  const known = await kindTest(kind, ctx, ids);
  if (!known.ok) return known;
  const { bin, keep } = known.value;
  const kept = deletions.filter(({ id }) => keep(id));
  return ok(kept.map((deletion) => recordOf(deletion, bin.get(deletion.id), kind.mergeColumn)));
}

/** One page of the records of this kind deleted since `since`, oldest deletion first. */
export async function deletedPage(
  kind: DeletedKind,
  ctx: CallContext,
  { since, cursor }: DeletedQuery,
): Promise<Outcome<Page<DeletedRecord>>> {
  const after = afterOf(cursor);
  if (!after.ok) return after;
  const log = await logOf(kind, ctx, since);
  if (!log.ok) return log;
  const whole = complete(log.value, since);
  if (!whole.ok) return whole;
  const left = ordered(log.value, since, after.value);
  const page = left.slice(0, pageSize);
  const records = await recordsOf(kind, ctx, page);
  if (!records.ok) return records;
  const last = page.at(-1);
  const more = left.length > pageSize && last !== undefined;
  return ok({ items: records.value, ...(more ? { nextCursor: `${Date.parse(last.deletedAt)}-${last.id}` } : {}) });
}
