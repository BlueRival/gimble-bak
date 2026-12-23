import {
  CallCreate,
  CallUpdate,
  CompanyCreate,
  CompanyUpdate,
  ContactCreate,
  CustomFields,
  ContactUpdate,
  type Crm,
  type CrmError,
  DealCreate,
  DealUpdate,
  DeleteOptions,
  LeadConvert,
  LeadCreate,
  LeadUpdate,
  ListQuery,
  LoggedEmailCreate,
  LoggedEmailUpdate,
  MeetingCreate,
  MeetingUpdate,
  NoteCreate,
  NoteUpdate,
  type ObjectApi,
  type ObjectType,
  type Operation,
  type Result,
  SearchQuery,
  TaskCreate,
  TaskUpdate,
  UpdateOptions,
} from '../index.js';
import type { JsonObject, JsonValue } from '../connector.js';
import { z } from 'zod';

/** What checks 7 and 11 compare of a record a call returned. */
export interface Returned {
  readonly id: string;
  /** The record's property names and, after them, `customFields.<key>` for each custom field, each part sorted. */
  readonly keys: readonly string[];
  readonly customFields: z.infer<typeof CustomFields>;
}

/**
 * How a call ended: what it returned, as JSON (null for nothing), and the record when it returned one. A string is a
 * fault of the fixture's `input`.
 */
export type Ended =
  | { readonly ok: true; readonly value: JsonValue; readonly record?: Returned }
  | { readonly ok: false; readonly error: CrmError }
  | string;

type Call = (input: JsonObject) => Promise<Ended>;
// `all` walks every page of `list`.
type Calls = Readonly<Partial<Record<Operation, Call>>> & { readonly all: Call };

// A call on one record takes `{ id }` and the other arguments of the Crm method by name.
const ReadOptions = ListQuery.unwrap().pick({ fields: true });
const ReadInput = z.strictObject({ id: z.string(), options: ReadOptions.exactOptional() });
const DeleteInput = z.strictObject({ id: z.string(), options: DeleteOptions.exactOptional() });
const DeletedInput = z.strictObject({ since: z.string(), cursor: z.string().exactOptional() });
const ConvertInput = z.strictObject({ id: z.string(), input: LeadConvert });
const AllQuery = ListQuery.unwrap().omit({ cursor: true });

const UnifiedRecord = z.looseObject({ id: z.string(), customFields: CustomFields });

function ended<T>(result: Result<T>): Ended {
  if (!result.ok) return { ok: false, error: result.error };
  const json = z.json().safeParse(result.value);
  const value = json.success ? json.data : null;
  const parsed = UnifiedRecord.safeParse(result.value);
  if (!parsed.success) return { ok: true, value };
  const { id, customFields } = parsed.data;
  const custom = Object.keys(customFields).map((key) => `customFields.${key}`);
  const record = { id, keys: [...Object.keys(parsed.data).sort(), ...custom.sort()], customFields };
  return { ok: true, value, record };
}

async function walked<R>(items: AsyncIterable<Result<R>>): Promise<Result<null>> {
  for await (const item of items) if (!item.ok) return item;
  return { ok: true, value: null };
}

function parsed<T, V>(schema: z.ZodType<T>, input: JsonObject, run: (value: T) => Promise<Result<V>>): Promise<Ended> {
  const value = schema.safeParse(input);
  if (!value.success) return Promise.resolve(`its input does not fit the operation: ${z.prettifyError(value.error)}`);
  return run(value.data).then(ended);
}

interface Inputs<C, U> {
  readonly create: z.ZodType<C>;
  readonly update: z.ZodType<{ readonly id: string; readonly changes: U; readonly options?: UpdateOptions }>;
}

// Built once: making a zod schema costs far more than parsing with it.
function inputsOf<C, U>(create: z.ZodType<C>, update: z.ZodType<U>): Inputs<C, U> {
  const options = UpdateOptions.exactOptional();
  return { create, update: z.strictObject({ id: z.string(), changes: update, options }) };
}
const readOnly = inputsOf(z.never(), z.never());
const inputs = {
  company: inputsOf(CompanyCreate, CompanyUpdate),
  contact: inputsOf(ContactCreate, ContactUpdate),
  lead: inputsOf(LeadCreate, LeadUpdate),
  deal: inputsOf(DealCreate, DealUpdate),
  task: inputsOf(TaskCreate, TaskUpdate),
  call: inputsOf(CallCreate, CallUpdate),
  meeting: inputsOf(MeetingCreate, MeetingUpdate),
  note: inputsOf(NoteCreate, NoteUpdate),
  email: inputsOf(LoggedEmailCreate, LoggedEmailUpdate),
};

function objectCalls<R, C, U>(api: ObjectApi<R, C, U>, { create, update }: Inputs<C, U>): Calls {
  return {
    list: (input) => parsed(ListQuery, input, (query) => api.list(query)),
    all: (input) => parsed(AllQuery, input, (query) => walked(api.all(query))),
    get: (input) => parsed(ReadInput, input, ({ id, options }) => api.get(id, options)),
    create: (input) => parsed(create, input, (value) => api.create(value)),
    update: (input) => parsed(update, input, ({ id, changes, options }) => api.update(id, changes, options)),
    delete: (input) => parsed(DeleteInput, input, ({ id, options }) => api.delete(id, options)),
    search: (input) => parsed(SearchQuery, input, (query) => api.search(query)),
    list_deleted: (input) => parsed(DeletedInput, input, (query) => api.listDeleted(query)),
  };
}

function callsOf(crm: Crm): Readonly<Record<ObjectType, Calls>> {
  const { leads } = crm;
  return {
    user: objectCalls(crm.users, readOnly),
    company: objectCalls(crm.companies, inputs.company),
    contact: objectCalls(crm.contacts, inputs.contact),
    lead: {
      ...objectCalls(leads, inputs.lead),
      convert: (input) => parsed(ConvertInput, input, ({ id, input: value }) => leads.convert(id, value)),
    },
    deal: objectCalls(crm.deals, inputs.deal),
    pipeline: objectCalls(crm.pipelines, readOnly),
    task: objectCalls(crm.tasks, inputs.task),
    call: objectCalls(crm.calls, inputs.call),
    meeting: objectCalls(crm.meetings, inputs.meeting),
    note: objectCalls(crm.notes, inputs.note),
    email: objectCalls(crm.emails, inputs.email),
  };
}

/** The call a call fixture names. */
export interface CallOf {
  readonly objectType: ObjectType;
  readonly operation: Operation;
  readonly input?: JsonObject;
}

/** Makes the call of a call fixture through the Crm, the way an application would. */
export function runCall(crm: Crm, { objectType, operation, input = {} }: CallOf): Promise<Ended> {
  const call = callsOf(crm)[objectType][operation];
  return call === undefined ? Promise.resolve('convert is an operation of leads only.') : call(input);
}

/** Walks every page of the list a call fixture names through the Crm's `all`. */
export function runAll(crm: Crm, { objectType, input = {} }: Omit<CallOf, 'operation'>): Promise<Ended> {
  return callsOf(crm)[objectType].all(input);
}
