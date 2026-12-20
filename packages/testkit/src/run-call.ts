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
} from 'gimble';
import type { JsonObject } from 'gimble/connector';
import { z } from 'zod';

/** How a call ended, with the custom fields of the record it returned. A string is a fault of the fixture's `input`. */
export type Ended =
  | { readonly ok: true; readonly customFields?: z.infer<typeof CustomFields> }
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

const Returned = z.object({ customFields: CustomFields });

function ended<T>(result: Result<T>): Ended {
  if (!result.ok) return { ok: false, error: result.error };
  const record = Returned.safeParse(result.value);
  return record.success ? { ok: true, customFields: record.data.customFields } : { ok: true };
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

function objectCalls<R, C, U>(api: ObjectApi<R, C, U>, create: z.ZodType<C>, update: z.ZodType<U>): Calls {
  const UpdateInput = z.strictObject({ id: z.string(), changes: update, options: UpdateOptions.exactOptional() });
  return {
    list: (input) => parsed(ListQuery, input, (query) => api.list(query)),
    all: (input) => parsed(AllQuery, input, (query) => walked(api.all(query))),
    get: (input) => parsed(ReadInput, input, ({ id, options }) => api.get(id, options)),
    create: (input) => parsed(create, input, (value) => api.create(value)),
    update: (input) => parsed(UpdateInput, input, ({ id, changes, options }) => api.update(id, changes, options)),
    delete: (input) => parsed(DeleteInput, input, ({ id, options }) => api.delete(id, options)),
    search: (input) => parsed(SearchQuery, input, (query) => api.search(query)),
    list_deleted: (input) => parsed(DeletedInput, input, (query) => api.listDeleted(query)),
  };
}

function callsOf(crm: Crm): Readonly<Record<ObjectType, Calls>> {
  const { leads } = crm;
  return {
    user: objectCalls(crm.users, z.never(), z.never()),
    company: objectCalls(crm.companies, CompanyCreate, CompanyUpdate),
    contact: objectCalls(crm.contacts, ContactCreate, ContactUpdate),
    lead: {
      ...objectCalls(leads, LeadCreate, LeadUpdate),
      convert: (input) => parsed(ConvertInput, input, ({ id, input: value }) => leads.convert(id, value)),
    },
    deal: objectCalls(crm.deals, DealCreate, DealUpdate),
    pipeline: objectCalls(crm.pipelines, z.never(), z.never()),
    task: objectCalls(crm.tasks, TaskCreate, TaskUpdate),
    call: objectCalls(crm.calls, CallCreate, CallUpdate),
    meeting: objectCalls(crm.meetings, MeetingCreate, MeetingUpdate),
    note: objectCalls(crm.notes, NoteCreate, NoteUpdate),
    email: objectCalls(crm.emails, LoggedEmailCreate, LoggedEmailUpdate),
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
