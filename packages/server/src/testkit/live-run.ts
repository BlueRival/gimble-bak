import type { Crm, ObjectApi, ObjectType, Page, RecordRef, Result } from '../index.js';
import type { Clock, JsonValue } from '../connector.js';
import type { Ended } from './run-call.js';
import type { Profile } from './values.js';

// What every step of the live suite shares: the run, the problems it reports, and the walk over pages.

export type LiveStep =
  'start' | 'create' | 'update' | 'search' | 'list' | 'delete' | 'list_deleted' | 'unsupported' | 'changes' | 'cleanup';

/** One thing the CRM did that a correct connector does not do. */
export interface LiveProblem {
  readonly objectType?: ObjectType;
  readonly step: LiveStep;
  readonly message: string;
}

export interface Run {
  readonly crm: Crm;
  readonly seed: number;
  readonly profile: Profile;
  readonly clock: Clock;
  readonly tag: string;
  /** Milliseconds since 1970 when the run started. */
  readonly start: number;
  /** Every record this run created, in order. Only these are updated and deleted. */
  readonly created: RecordRef[];
}

interface Identified {
  readonly id: string;
}
/** The calls of any object, seen only as records with an id. */
export type AnyApi = ObjectApi<Identified, never, never>;

export function apiOf(crm: Crm, objectType: ObjectType): AnyApi {
  const apis: Readonly<Record<ObjectType, AnyApi>> = {
    user: crm.users,
    company: crm.companies,
    contact: crm.contacts,
    lead: crm.leads,
    deal: crm.deals,
    pipeline: crm.pipelines,
    task: crm.tasks,
    call: crm.calls,
    meeting: crm.meetings,
    note: crm.notes,
    email: crm.emails,
  };
  return apis[objectType];
}

/** A call's end as the live suite reads it: the JSON it returned and the record's id, or what went wrong. */
export type Checked =
  | { readonly ok: true; readonly value: JsonValue; readonly id?: string }
  | { readonly ok: false; readonly message: string };

export function checked(ended: Ended): Checked {
  if (typeof ended === 'string') return { ok: false, message: `The suite made input that does not fit: ${ended}` };
  if (!ended.ok) return { ok: false, message: `${ended.error.code}: ${ended.error.message}` };
  const { value, record } = ended;
  return record === undefined ? { ok: true, value } : { ok: true, value, id: record.id };
}

export const problem = (objectType: ObjectType, step: LiveStep, message: string): LiveProblem => ({
  objectType,
  step,
  message,
});

/** Asks for one page; `cursor` is absent for the first. */
export type NextPage = (cursor?: string) => Promise<Result<Page<Identified>>>;

/** Whether `stop` turned true on a page, or what went wrong. Stops after `maxPages` pages. */
export async function walkPages(
  next: NextPage,
  stop: (items: readonly Identified[]) => boolean,
  maxPages: number,
): Promise<boolean | string> {
  const seen = new Set<string>();
  let page = await next();
  for (let count = 1; ; count += 1) {
    if (!page.ok) return `${page.error.code}: ${page.error.message}`;
    if (stop(page.value.items)) return true;
    const cursor = page.value.nextCursor;
    if (cursor === undefined || count >= maxPages) return false;
    if (seen.has(cursor)) return 'A page gave the same next cursor as an earlier page.';
    seen.add(cursor);
    page = await next(cursor);
  }
}

/** Whether a page holds the record. */
export const holds =
  (id: string) =>
  (items: readonly Identified[]): boolean =>
    items.some((item) => item.id === id);

/** The cursor as a query part: none for the first page. */
export const at = (cursor: string | undefined) => (cursor === undefined ? {} : { cursor });

const deadlineMs = 60_000;
const pauseMs = 2_000;

/** Tries until `attempt` gives anything but false, for up to a minute when the CRM is eventually consistent. */
export async function untilFound(
  run: Run,
  eventual: boolean,
  attempt: () => Promise<boolean | string>,
): Promise<boolean | string> {
  const deadline = run.clock.now() + (eventual ? deadlineMs : 0);
  let result = await attempt();
  while (result === false && run.clock.now() < deadline) {
    await run.clock.sleep(pauseMs);
    result = await attempt();
  }
  return result;
}
