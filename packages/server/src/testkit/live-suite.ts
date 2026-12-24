import type { Capabilities, Crm, ObjectCapabilities, ObjectType, Page, RecordRef, Result } from '../index.js';
import { type Clock, systemClock } from '../connector.js';
import { unlistedCalls } from './generic-client.js';
import { exercise } from './live-object.js';
import { type Recorder, recordedCrm } from './live-record.js';
import { apiOf, at, checked, holds, type LiveProblem, problem, type Run, untilFound, walkPages } from './live-run.js';
import type { WritableType } from './makers.js';
import { runCall } from './run-call.js';
import type { Profile, Refs } from './values.js';

// The live suite of section 10 of the connector contract: the generic client run against a real CRM.

export interface LiveInput {
  /** A Crm open on a sandbox connection. */
  readonly crm: Crm;
  /** Chooses the values. Run again with the seed of a failure to make the same calls. */
  readonly seed: number;
  /** Absent means plain. */
  readonly profile?: Profile;
  /** Absent means the system clock. */
  readonly clock?: Clock;
  /** Receives the seed and every problem. Absent means console.log. */
  readonly log?: (line: string) => void;
  /** Saves each call that sends a request as a call fixture. Absent means nothing is saved. */
  readonly record?: Recorder;
}

export interface LiveReport {
  readonly passed: boolean;
  readonly seed: number;
  /** In the name or subject of every record the run created. */
  readonly tag: string;
  readonly problems: readonly LiveProblem[];
  /** Every record the run created, in order. */
  readonly records: readonly RecordRef[];
}

const order: readonly WritableType[] = [
  'company',
  'contact',
  'lead',
  'deal',
  'task',
  'call',
  'meeting',
  'note',
  'email',
];
const maxPages = 200;
const dayMs = 24 * 60 * 60 * 1000;
const sweepPages = 20;
const tagged = /gimble-live-\d+-(\d+)/;

const lists = (caps: ObjectCapabilities | undefined, ...operations: readonly string[]) =>
  operations.every((operation) => caps?.operations.some((listed) => listed === operation) === true);

interface Found<T> {
  readonly items: readonly T[];
  readonly problems: readonly LiveProblem[];
}

/** The first page of users or pipelines, when the connection lists them. */
async function firstPage<T>(objectType: ObjectType, listed: boolean, list: () => Promise<Result<Page<T>>>) {
  if (!listed) return { items: [], problems: [] };
  const page = await list();
  const found: Found<T> = page.ok
    ? { items: page.value.items, problems: [] }
    : { items: [], problems: [problem(objectType, 'start', `list: ${page.error.code}: ${page.error.message}`)] };
  return found;
}

/** What generated records may point at: the users and pipelines the connection lists, and the run's records. */
async function refsOf(run: Run, { objects }: Capabilities) {
  const users = await firstPage('user', lists(objects.user, 'list'), () => run.crm.users.list());
  const pipelines = await firstPage('pipeline', lists(objects.pipeline, 'list'), () => run.crm.pipelines.list());
  const refs: Refs = {
    users: users.items.map(({ id }) => id),
    pipelines: pipelines.items.map(({ id, stages }) => ({ id, stages })),
    records: run.created,
  };
  return { refs, problems: [...users.problems, ...pipelines.problems] };
}

interface Target {
  readonly objectType: ObjectType;
  readonly id: string;
}

async function deleted(run: Run, { objectType, id }: Target, step: 'delete' | 'cleanup') {
  const result = checked(await runCall(run.crm, { objectType, operation: 'delete', input: { id } }));
  return result.ok ? [] : [problem(objectType, step, `delete ${id}: ${result.message}`)];
}

/** Records a crashed run left behind: tagged more than a day before this run. */
function stale(run: Run, items: readonly { readonly id: string }[]): readonly string[] {
  return items.flatMap((item) => {
    const time = tagged.exec(JSON.stringify(item))?.[1];
    return time !== undefined && Number(time) < run.start - dayMs ? [item.id] : [];
  });
}

/** Deletes the tagged records that runs older than a day left behind. */
async function sweep(run: Run, { objects }: Capabilities): Promise<LiveProblem[]> {
  const problems: LiveProblem[] = [];
  for (const objectType of order.filter((type) => lists(objects[type], 'list', 'delete'))) {
    const ids: string[] = [];
    const api = apiOf(run.crm, objectType);
    const collect = (items: readonly { readonly id: string }[]) => {
      ids.push(...stale(run, items));
      return false;
    };
    const walked = await walkPages((cursor) => api.list(at(cursor)), collect, sweepPages);
    if (typeof walked === 'string') problems.push(problem(objectType, 'cleanup', `list: ${walked}`));
    for (const id of ids) problems.push(...(await deleted(run, { objectType, id }, 'cleanup')));
  }
  return problems;
}

/** After a delete, `get` must say the record is not found. */
async function stillThere(run: Run, { objectType, id }: RecordRef): Promise<LiveProblem[]> {
  const got = checked(await runCall(run.crm, { objectType, operation: 'get', input: { id } }));
  if (!got.ok && got.message.startsWith('not_found:')) return [];
  return [problem(objectType, 'delete', `get ${id} after delete gave ${got.ok ? 'the record' : got.message}.`)];
}

/** After a delete, `listDeleted` must give the record. */
async function listedDeleted(run: Run, { objectType, id }: RecordRef): Promise<LiveProblem[]> {
  const since = new Date(run.start).toISOString();
  const api = apiOf(run.crm, objectType);
  const find = () => walkPages((cursor) => api.listDeleted({ since, ...at(cursor) }), holds(id), maxPages);
  const found = await untilFound(run, true, find);
  return found === true ? [] : [problem(objectType, 'list_deleted', found || `${id} is not listed.`)];
}

/** Step 5: deletes a record, then checks that it is gone and, where listed, that it is listed as deleted. */
async function removed(run: Run, ref: RecordRef, caps: ObjectCapabilities): Promise<LiveProblem[]> {
  const problems = await deleted(run, ref, 'delete');
  if (problems.length > 0) return problems;
  const gone = lists(caps, 'get') ? await stillThere(run, ref) : [];
  const listed = lists(caps, 'list_deleted') ? await listedDeleted(run, ref) : [];
  return [...gone, ...listed];
}

/** Step 6: one operation the connection does not list must return unsupported. */
async function unlisted(run: Run, capabilities: Capabilities): Promise<LiveProblem[]> {
  const [call] = unlistedCalls(capabilities);
  if (call === undefined) return [];
  const result = checked(await runCall(run.crm, call));
  if (!result.ok && result.message.startsWith('unsupported:')) return [];
  const gave = result.ok ? 'it worked' : result.message;
  const message = `${call.operation} is not listed, so it must return unsupported; ${gave}.`;
  return [problem(call.objectType, 'unsupported', message)];
}

/** Deletes what the run created and did not delete yet. */
async function cleanedUp(run: Run, { objects }: Capabilities, left: readonly RecordRef[]): Promise<LiveProblem[]> {
  const problems: LiveProblem[] = [];
  for (const ref of left) {
    if (lists(objects[ref.objectType], 'delete')) problems.push(...(await deleted(run, ref, 'cleanup')));
    else problems.push(problem(ref.objectType, 'cleanup', `Delete is not listed, so ${ref.id} stays in the CRM.`));
  }
  return problems;
}

/** Steps 1 to 4 on every object that lists create. */
async function exercised(run: Run, capabilities: Capabilities, refs: Refs): Promise<LiveProblem[]> {
  const problems: LiveProblem[] = [];
  for (const objectType of order) {
    const caps = capabilities.objects[objectType];
    if (caps !== undefined && lists(caps, 'create')) {
      problems.push(...(await exercise(run, { objectType, capabilities: caps }, refs)));
    }
  }
  return problems;
}

/** Step 5 on every created record whose object lists delete, newest first. Adds each deleted id to `gone`. */
async function deletedAll(run: Run, { objects }: Capabilities, gone: Set<string>): Promise<LiveProblem[]> {
  const problems: LiveProblem[] = [];
  for (const ref of run.created.toReversed()) {
    const caps = objects[ref.objectType];
    if (caps === undefined || !lists(caps, 'delete')) continue;
    problems.push(...(await removed(run, ref, caps)));
    gone.add(ref.id);
  }
  return problems;
}

/** Steps 1 to 6 on every object, then cleanup, also after a throw. */
async function steps(run: Run, capabilities: Capabilities): Promise<LiveProblem[]> {
  const problems = await sweep(run, capabilities);
  const { refs, problems: start } = await refsOf(run, capabilities);
  problems.push(...start);
  const gone = new Set<string>();
  try {
    problems.push(...(await exercised(run, capabilities, refs)));
    problems.push(...(await deletedAll(run, capabilities, gone)));
    problems.push(...(await unlisted(run, capabilities)));
  } finally {
    problems.push(
      ...(await cleanedUp(
        run,
        capabilities,
        run.created.filter(({ id }) => !gone.has(id)),
      )),
    );
  }
  return problems;
}

function describe({ objectType, step, message }: LiveProblem): string {
  return `${objectType === undefined ? '' : `${objectType} `}${step}: ${message}`;
}

/**
 * Runs the generic client against a real CRM: creates, reads, updates, finds and deletes a tagged record of every
 * object the connection lists, and deletes whatever it created, also after a failure.
 */
export async function runLiveSuite(input: LiveInput): Promise<LiveReport> {
  const { seed, profile = 'plain', clock = systemClock, log = console.log, record } = input;
  const start = clock.now();
  const source = `sandbox ${new Date(start).toISOString().slice(0, 10)}`;
  const crm = record === undefined ? input.crm : recordedCrm(input.crm, { recorder: record, source, log });
  const tag = `gimble-live-${String(seed)}-${String(start)}`;
  const run: Run = { crm, seed, profile, clock, start, tag, created: [] };
  log(`Live suite: seed ${String(seed)}, run tag ${run.tag}.`);
  const capabilities = await crm.capabilities();
  const problems = capabilities.ok
    ? await steps(run, capabilities.value)
    : [{ step: 'start' as const, message: `capabilities: ${capabilities.error.message}` }];
  for (const found of problems) log(`Seed ${String(seed)}: ${describe(found)}`);
  return { passed: problems.length === 0, seed, tag, problems, records: run.created };
}
