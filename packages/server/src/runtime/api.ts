import type { z } from 'zod';
import type { objectSchemas, RecordOf } from '../contract/objects.js';
import type { WatchInput, WatchStep } from '../model/changes.js';
import type { QuotaReading } from '../model/connection.js';
import type { FieldDefinition } from '../model/fields.js';
import type { Capabilities, DeletedRecord, ListQuery, ObjectType, Page, SearchQuery } from '../model/operations.js';
import type { LeadConvert, LeadConvertResult } from '../model/people.js';
import type { Instant, SavedWatch, WatchId } from '../model/primitives.js';
import type { Result } from '../model/result.js';
import type { DeleteOptions, UpdateOptions } from '../model/shared.js';

/** What a caller may pass: plain strings and objects. Gimble checks them when the call is made. */
export type Input<Schema extends z.ZodType> = z.input<Schema>;

/**
 * The operations of one object type. Every method is always there. One that the connection does not support returns
 * `unsupported` before anything is sent; `capabilities()` says which ones work.
 */
export interface ObjectApi<R, C, U> {
  /** Gives one page. Pass its `nextCursor` as `cursor` to get the page after it. */
  list: (query?: Input<typeof ListQuery>) => Promise<Result<Page<R>>>;
  /** Gives every record of every page, and ends after the first error. */
  all: (query?: Omit<Input<typeof ListQuery>, 'cursor'>) => AsyncIterable<Result<R>>;
  get: (id: string, options?: Pick<Input<typeof ListQuery>, 'fields'>) => Promise<Result<R>>;
  create: (input: C) => Promise<Result<R>>;
  update: (id: string, changes: U, options?: Input<typeof UpdateOptions>) => Promise<Result<R>>;
  delete: (id: string, options?: Input<typeof DeleteOptions>) => Promise<Result<void>>;
  search: (query: Input<typeof SearchQuery>) => Promise<Result<Page<R>>>;
  listDeleted: (query: DeletedInput) => Promise<Result<Page<DeletedRecord>>>;
}

export interface DeletedInput {
  /** The time from which deletions are listed, such as "2026-01-31T09:30:00Z". */
  readonly since: string;
  readonly cursor?: string;
}

type Schemas = typeof objectSchemas;

/** The operations of the records of type `K`. */
export type ApiOf<K extends ObjectType> = ObjectApi<
  RecordOf<K>,
  Input<Schemas[K]['create']>,
  Input<Schemas[K]['update']>
>;

/** The operations of leads: those of every object, and `convert`. */
export interface LeadApi extends ApiOf<'lead'> {
  /** Turns a lead into a contact, and into a company and a deal when asked. */
  convert: (id: string, input: Input<typeof LeadConvert>) => Promise<Result<LeadConvertResult>>;
}

/** The fields of the records of one connection, the ones its tenant added included. */
export interface FieldsApi {
  list: (objectType: ObjectType) => Promise<Result<readonly FieldDefinition[]>>;
  /** Forgets the kept definitions of this object, so the next call that needs them asks the CRM. */
  refresh: (objectType: ObjectType) => void;
}

/** A watch that runs. */
export interface Watch {
  /** The CRM sends it in the address of every request. Store `watch` under it. */
  readonly watchId: WatchId;
  /** Holds the secret of the watch. Store it as a secret. */
  readonly watch: SavedWatch;
  /** When the CRM ends the watch. Start one that `replaces` it before then. Absent when it does not end by itself. */
  readonly endsAt?: Instant;
  /**
   * What an administrator of the CRM account must do before the CRM sends anything. Absent when nothing is left to do.
   * It can hold the secret of the watch, so show it to nobody else and do not log it.
   */
  readonly steps?: readonly WatchStep[];
}

/** Tells the application about records that change. `capabilities()` says which changes a connection can report. */
export interface ChangesApi {
  /**
   * Asks the CRM to call an address of the application when records change. Pass each request to `receiveChanges`.
   * Keep a watch that was replaced until its `endsAt`, or for a day: requests for it can still arrive.
   */
  watch: (input: Input<typeof WatchInput>) => Promise<Result<Watch>>;
  /** Ends a watch. It succeeds when the CRM has ended it already. */
  stop: (input: { readonly watch: string }) => Promise<Result<void>>;
}

/** One open connection to the CRM account of a customer. It looks the same whichever CRM is behind it. */
export interface Crm {
  readonly users: ApiOf<'user'>;
  readonly companies: ApiOf<'company'>;
  readonly contacts: ApiOf<'contact'>;
  readonly leads: LeadApi;
  readonly deals: ApiOf<'deal'>;
  readonly pipelines: ApiOf<'pipeline'>;
  readonly tasks: ApiOf<'task'>;
  readonly calls: ApiOf<'call'>;
  readonly meetings: ApiOf<'meeting'>;
  readonly notes: ApiOf<'note'>;
  readonly emails: ApiOf<'email'>;
  readonly fields: FieldsApi;
  readonly changes: ChangesApi;
  /** What works on this connection. Anything that is not in it returns `unsupported`. */
  capabilities: () => Promise<Result<Capabilities>>;
  /** The last quota readings that the CRM sent. Empty when it has not sent any. */
  limits: () => Promise<Result<readonly QuotaReading[]>>;
  /** Ends the calls in flight and forgets everything. Resolves once a token refresh that was already sent is saved. */
  close: () => Promise<void>;
}
