import type { Crm, LeadApi, ObjectApi, ObjectType, Operation, Result } from '../index.js';
import { z } from 'zod';
import { CallFixture } from './fixtures.js';
import type { Exchange } from './recording.js';

// Recording, in section 10 of the connector contract: each call of a live run saved as a call fixture.

export interface Recorder {
  /** The exchanges since the last take: `take` of a `recordingFetch`. */
  readonly take: () => readonly Exchange[];
  /** Replaces the ids that identify the tenant in a fixture's JSON text. */
  readonly scrub: (text: string) => string;
  /** Keeps one fixture. `file` is `<object>/live-<n>-<operation>.json`; the caller puts it under the version. */
  readonly save: (file: string, fixture: CallFixture) => void | Promise<void>;
}

interface Recording {
  readonly recorder: Recorder;
  /** `sandbox <date of the run>`. */
  readonly source: string;
  readonly log: (line: string) => void;
}

type Call = <T>(operation: Operation, input: object, run: () => Promise<Result<T>>) => Promise<Result<T>>;

/** The fixture of one call, as JSON text before scrub. */
function fixtureText<T>(
  source: string,
  call: { operation: Operation; input: object; result: Result<T> },
  exchanges: readonly Exchange[],
) {
  const { operation, input, result } = call;
  const [first] = exchanges;
  const expect = result.ok ? { ok: true } : { ok: false, code: result.error.code, retryable: result.error.retryable };
  const responses = exchanges.map(({ response }) => response);
  return JSON.stringify({ source, operation, input, request: first?.request, responses, expect });
}

/** The scrubbed fixture, or what is wrong with it. */
function scrubbed(text: string): CallFixture | string {
  try {
    const parsed = CallFixture.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : z.prettifyError(parsed.error);
  } catch (error) {
    return `It is not JSON: ${String(error)}`;
  }
}

/** Makes calls of one object, and saves each one that sent a request as a fixture. */
function callsOf(objectType: ObjectType, { recorder, source, log }: Recording, count: { n: number }): Call {
  return async (operation, input, run) => {
    recorder.take();
    const result = await run();
    const exchanges = recorder.take();
    if (exchanges.length === 0) return result;
    count.n += 1;
    const file = `${objectType}/live-${String(count.n).padStart(3, '0')}-${operation}.json`;
    const fixture = scrubbed(recorder.scrub(fixtureText(source, { operation, input, result }, exchanges)));
    if (typeof fixture === 'string') log(`Recording: ${file} is not saved: ${fixture}`);
    else await recorder.save(file, fixture);
    return result;
  };
}

const withOptions = <V>(options: V | undefined) => (options === undefined ? {} : { options });

function recordedApi<R, C extends object, U>(api: ObjectApi<R, C, U>, call: Call): ObjectApi<R, C, U> {
  return {
    list: (query) => call('list', query ?? {}, () => api.list(query)),
    all: (query) => api.all(query),
    get: (id, options) => call('get', { id, ...withOptions(options) }, () => api.get(id, options)),
    create: (input) => call('create', input, () => api.create(input)),
    update: (id, changes, options) =>
      call('update', { id, changes, ...withOptions(options) }, () => api.update(id, changes, options)),
    delete: (id, options) => call('delete', { id, ...withOptions(options) }, () => api.delete(id, options)),
    search: (query) => call('search', query, () => api.search(query)),
    listDeleted: (query) => call('list_deleted', query, () => api.listDeleted(query)),
  };
}

function recordedLeads(api: LeadApi, call: Call): LeadApi {
  return {
    ...recordedApi(api, call),
    convert: (id, input) => call('convert', { id, input }, () => api.convert(id, input)),
  };
}

/**
 * The Crm, with each call of an object saved as a call fixture. The fields, capabilities and limits are not, and
 * neither are the users, who are the people of the account.
 */
export function recordedCrm(crm: Crm, recording: Recording): Crm {
  const count = { n: 0 };
  const call = (objectType: ObjectType) => callsOf(objectType, recording, count);
  return {
    users: crm.users,
    companies: recordedApi(crm.companies, call('company')),
    contacts: recordedApi(crm.contacts, call('contact')),
    leads: recordedLeads(crm.leads, call('lead')),
    deals: recordedApi(crm.deals, call('deal')),
    pipelines: recordedApi(crm.pipelines, call('pipeline')),
    tasks: recordedApi(crm.tasks, call('task')),
    calls: recordedApi(crm.calls, call('call')),
    meetings: recordedApi(crm.meetings, call('meeting')),
    notes: recordedApi(crm.notes, call('note')),
    emails: recordedApi(crm.emails, call('email')),
    fields: crm.fields,
    changes: crm.changes,
    capabilities: () => crm.capabilities(),
    limits: () => crm.limits(),
    close: () => crm.close(),
  };
}
