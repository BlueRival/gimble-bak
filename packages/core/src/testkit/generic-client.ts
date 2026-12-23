/**
 * Check 9: the generic client. It knows only `Crm` and what `capabilities()` lists, so it is the same for every
 * connector and version. It calls each operation the connection does not list, and the fixtures must use each one
 * it does.
 */
import { type Capabilities, ObjectType, Operation } from '../index.js';
import type { JsonObject } from '../connector.js';
import { told } from './call-checks.js';
import type { CallOf, Ended } from './run-call.js';

const at = '2026-01-01T00:00:00Z';
const links = [{ objectType: 'company', id: 'c-0' }];

/** For each object, a value its create and update both take. Users and pipelines are read only. */
const samples: Partial<Record<ObjectType, JsonObject>> = {
  company: { name: 'Example Ltd' },
  contact: { lastName: 'Example' },
  lead: { lastName: 'Example' },
  deal: { name: 'Example deal' },
  task: { subject: 'Example', links, done: false },
  call: { links, at },
  meeting: { links, startAt: at, endAt: '2026-01-01T01:00:00Z', allDay: false, attendees: [] },
  note: { links, body: 'Example' },
  email: { links, at, to: [], cc: [] },
};

const id = 'x-0';
const fixed: Readonly<Record<Exclude<Operation, 'create' | 'update' | 'convert'>, JsonObject>> = {
  list: {},
  get: { id },
  delete: { id },
  search: { field: 'name', value: 'Example' },
  list_deleted: { since: at },
};
const convert = { id, input: { contact: { mode: 'create' }, company: { mode: 'none' } } };

/** The input the client gives an operation of an object, or undefined when the object has no such operation. */
function inputOf(objectType: ObjectType, operation: Operation): JsonObject | undefined {
  const sample = samples[objectType];
  if (operation === 'create') return sample;
  if (operation === 'update') return sample === undefined ? undefined : { id, changes: sample };
  if (operation === 'convert') return objectType === 'lead' ? convert : undefined;
  return fixed[operation];
}

/** Every call the Crm offers that `capabilities` does not list, with an input that fits it. */
export function unlistedCalls({ objects }: Capabilities): readonly Required<CallOf>[] {
  return ObjectType.options.flatMap((objectType) => {
    const listed = objects[objectType]?.operations ?? [];
    return Operation.options.flatMap((operation) => {
      const input = inputOf(objectType, operation);
      return input === undefined || listed.includes(operation) ? [] : [{ objectType, operation, input }];
    });
  });
}

/** One object's operations that `capabilities` lists and no call fixture uses, in the order of the model. */
export function unusedOperations({ objects }: Capabilities, used: readonly CallOf[]) {
  const usedKeys = new Set(used.map(({ objectType, operation }) => `${objectType}.${operation}`));
  return ObjectType.options.flatMap((objectType) => {
    const listed = objects[objectType]?.operations ?? [];
    const missing = listed.filter((operation) => !usedKeys.has(`${objectType}.${operation}`));
    return missing.length === 0 ? [] : [{ objectType, operations: missing }];
  });
}

/** What is wrong with how a call that `capabilities()` does not list ended, given the requests it sent. */
function unlistedProblem(ended: Ended, requests: number): string | undefined {
  if (typeof ended === 'string') return ended;
  if (requests > 0) return `it should send no request and sent ${String(requests)}.`;
  if (ended.ok) return 'it should return unsupported and succeeded.';
  if (ended.error.code === 'unsupported') return undefined;
  return `it should return unsupported and returned ${told(ended.error)}.`;
}

/** A problem the generic client found, on the object it was about when it was about one. */
export interface ClientProblem {
  readonly objectType?: ObjectType;
  readonly message: string;
}

/**
 * Runs each call `capabilities` does not list, one at a time so the requests counted by `sentToCalls` belong to that
 * call, and returns what is wrong with how each ended.
 */
export async function unlistedProblems(
  capabilities: Capabilities,
  run: (call: Required<CallOf>) => Promise<Ended>,
  sentToCalls: () => number,
): Promise<readonly ClientProblem[]> {
  const problems: ClientProblem[] = [];
  for (const call of unlistedCalls(capabilities)) {
    const before = sentToCalls();
    const problem = unlistedProblem(await run(call), sentToCalls() - before);
    if (problem === undefined) continue;
    const { objectType, operation } = call;
    problems.push({ objectType, message: `${operation} is not in capabilities(), and ${problem}` });
  }
  return problems;
}
