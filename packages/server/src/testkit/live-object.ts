import { type ObjectCapabilities, RemoteId, type SearchField } from '../index.js';
import type { JsonObject, JsonValue } from '../connector.js';
import { generate, type Generated } from './generate.js';
import { afterUpdate, comparable, differences, isList, isObject, stillHeld } from './live-compare.js';
import {
  apiOf,
  at,
  checked,
  holds,
  type LiveProblem,
  type LiveStep,
  problem,
  type Run,
  untilFound,
  walkPages,
} from './live-run.js';
import type { WritableType } from './makers.js';
import { runCall } from './run-call.js';
import type { Refs } from './values.js';

// Steps 1 to 4 of the live suite on one object: create, update, search and list one record.

interface Target {
  readonly objectType: WritableType;
  readonly capabilities: ObjectCapabilities;
}

/** The record the run created. */
interface Held extends Target {
  readonly id: string;
}

interface Check {
  readonly step: LiveStep;
  readonly written: JsonObject;
  /** The fields that must be empty. */
  readonly cleared: readonly string[];
}

const maxPages = 200;
const minuteMs = 60_000;

/** The written fields the record should give back: those the connection lists as readable. */
function readable(written: JsonObject, { fields }: ObjectCapabilities): JsonObject {
  return Object.fromEntries(Object.entries(written).filter(([name]) => fields[name]?.readable !== false));
}

/** Reads the record and compares it with what was written. */
async function readBack(run: Run, held: Held, { step, written, cleared }: Check): Promise<LiveProblem[]> {
  const { objectType, capabilities, id } = held;
  if (!capabilities.operations.includes('get')) return [];
  const got = checked(await runCall(run.crm, { objectType, operation: 'get', input: { id } }));
  if (!got.ok) return [problem(objectType, step, `get: ${got.message}`)];
  const expected = comparable(readable(written, capabilities));
  const found = [...differences(expected, got.value), ...stillHeld(got.value, cleared)];
  return found.map((message) => problem(objectType, step, message));
}

/** Compares the record a create or an update returned with what was written. */
function returned({ objectType, capabilities }: Target, { step, written, cleared }: Check, value: JsonValue) {
  const wrong = [...differences(comparable(readable(written, capabilities)), value), ...stillHeld(value, cleared)];
  return wrong.map((message) => problem(objectType, step, `The record it returned: ${message}`));
}

/** Updates the record and reads it back. Gives what the record holds after the update. */
async function updated(run: Run, held: Held, { create, update }: Generated) {
  const { objectType, id } = held;
  const { expected, cleared } = afterUpdate(create, update);
  const options = update.clear.length === 0 ? {} : { options: { clear: update.clear } };
  const input = { id, changes: update.changes, ...options };
  const result = checked(await runCall(run.crm, { objectType, operation: 'update', input }));
  if (!result.ok) return { written: create, problems: [problem(objectType, 'update', result.message)] };
  const check: Check = { step: 'update', written: expected, cleared };
  const problems = [...returned(held, check, result.value), ...(await readBack(run, held, check))];
  return { written: expected, problems };
}

function first(list: JsonValue | undefined, key: string): JsonValue | undefined {
  const item = isList(list) ? list[0] : undefined;
  return isObject(item) ? item[key] : undefined;
}

/** Where each search field's value is in a written record. */
export const searchValues: Readonly<Record<SearchField, (written: JsonObject) => JsonValue | undefined>> = {
  email: (written) => first(written['emails'], 'address'),
  phone: (written) => first(written['phones'], 'number'),
  domain: (written) => written['domain'],
  name: (written) => written['name'],
};

/** Step 3: finds the record by each listed search field that it holds a value for. */
async function searched(run: Run, { objectType, capabilities, id }: Held, written: JsonObject) {
  const api = apiOf(run.crm, objectType);
  const eventual = capabilities.searchConsistency === 'eventual';
  const problems: LiveProblem[] = [];
  for (const field of capabilities.operations.includes('search') ? capabilities.searchFields : []) {
    const value = searchValues[field](written);
    if (typeof value !== 'string') continue;
    const find = () => walkPages((cursor) => api.search({ field, value, ...at(cursor) }), holds(id), maxPages);
    const found = await untilFound(run, eventual, find);
    if (found !== true) problems.push(problem(objectType, 'search', found || `Search by ${field} did not find ${id}.`));
  }
  return problems;
}

/** Step 4: finds the record on the pages of `list`. */
async function listed(run: Run, { objectType, capabilities, id }: Held): Promise<LiveProblem[]> {
  if (!capabilities.operations.includes('list')) return [];
  const api = apiOf(run.crm, objectType);
  const since =
    capabilities.modifiedSince === 'reliable' ? { modifiedSince: new Date(run.start - minuteMs).toISOString() } : {};
  const find = () => walkPages((cursor) => api.list({ ...since, ...at(cursor) }), holds(id), maxPages);
  const found = await untilFound(run, capabilities.searchConsistency === 'eventual', find);
  return found === true ? [] : [problem(objectType, 'list', found || `List did not give ${id}.`)];
}

/** Creates one record with generated values. */
async function created(run: Run, target: Target, refs: Refs) {
  const { objectType, capabilities } = target;
  const fields = await run.crm.fields.list(objectType);
  if (!fields.ok) return `The field definitions could not be read: ${fields.error.message}`;
  const input = { objectType, capabilities, fields: fields.value, refs, seed: run.seed, tag: run.tag };
  const generated = generate({ ...input, profile: run.profile, now: run.start });
  const result = checked(await runCall(run.crm, { objectType, operation: 'create', input: generated.create }));
  if (!result.ok) return result.message;
  if (result.id === undefined) return 'Create did not return a record.';
  run.created.push({ objectType, id: RemoteId.parse(result.id) });
  const check: Check = { step: 'create', written: generated.create, cleared: [] };
  return { held: { ...target, id: result.id }, generated, problems: returned(target, check, result.value) };
}

/** Creates one record and checks it through every listed operation but delete. */
export async function exercise(run: Run, target: Target, refs: Refs): Promise<LiveProblem[]> {
  const made = await created(run, target, refs);
  if (typeof made === 'string') return [problem(target.objectType, 'create', made)];
  const { held, generated } = made;
  const read = await readBack(run, held, { step: 'create', written: generated.create, cleared: [] });
  const problems = [...made.problems, ...read];
  const after = target.capabilities.operations.includes('update')
    ? await updated(run, held, generated)
    : { written: generated.create, problems: [] };
  const found = [...(await searched(run, held, after.written)), ...(await listed(run, held))];
  return [...problems, ...after.problems, ...found];
}
