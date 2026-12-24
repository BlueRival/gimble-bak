import { z } from 'zod';
import { DueKind, FieldKey, Instant, RemoteId } from './primitives.js';

export const ObjectType = z.enum([
  'user',
  'company',
  'contact',
  'lead',
  'deal',
  'pipeline',
  'task',
  'call',
  'meeting',
  'note',
  'email',
]);
export type ObjectType = z.infer<typeof ObjectType>;

export const Operation = z.enum(['list', 'get', 'create', 'update', 'delete', 'search', 'list_deleted', 'convert']);
export type Operation = z.infer<typeof Operation>;

export const ListQuery = z
  .strictObject({
    modifiedSince: Instant.exactOptional(),
    cursor: z.string().min(1).exactOptional(),
    /** A hint. A page may hold fewer records than this. */
    pageSize: z.number().int().min(1).max(1000).exactOptional(),
    /** Absent means false. */
    includeArchived: z.boolean().exactOptional(),
    /** The custom fields to return. Absent means all. */
    fields: z.array(FieldKey).readonly().exactOptional(),
  })
  .readonly();
export type ListQuery = z.infer<typeof ListQuery>;

export const SearchField = z.enum(['email', 'phone', 'domain', 'name']);
export type SearchField = z.infer<typeof SearchField>;

export const SearchQuery = z
  .strictObject({
    field: SearchField,
    value: z.string().min(1).max(320),
    cursor: z.string().min(1).exactOptional(),
    pageSize: z.number().int().min(1).max(200).exactOptional(),
  })
  .readonly();
export type SearchQuery = z.infer<typeof SearchQuery>;

/** Builds the schema of one page of `item`. */
export function page<Item extends z.ZodType>(item: Item) {
  return z.strictObject({ items: z.array(item).readonly(), nextCursor: z.string().min(1).exactOptional() }).readonly();
}
/** One page of results. `nextCursor` is absent on the last page. */
export interface Page<Item> {
  readonly items: readonly Item[];
  readonly nextCursor?: string;
}

export const DeletedRecord = z
  .strictObject({
    id: RemoteId,
    deletedAt: Instant.exactOptional(),
    mergedInto: RemoteId.exactOptional(),
  })
  .readonly();
export type DeletedRecord = z.infer<typeof DeletedRecord>;

export const FieldCapability = z
  .strictObject({
    readable: z.boolean(),
    writable: z.enum(['always', 'create_only', 'update_only', 'never']),
    requiredOnCreate: z.boolean(),
    clearable: z.boolean(),
  })
  .readonly();
export type FieldCapability = z.infer<typeof FieldCapability>;

export const ObjectCapabilities = z
  .strictObject({
    operations: z.array(Operation).readonly(),
    modifiedSince: z.enum(['reliable', 'best_effort', 'none']),
    searchFields: z.array(SearchField).readonly(),
    searchConsistency: z.enum(['immediate', 'eventual']).exactOptional(),
    /** Whether the tenant can add fields to this object. */
    customFields: z.boolean(),
    optimisticConcurrency: z.boolean(),
    /** One entry for each unified field of the object, by its name. */
    fields: z.record(z.string(), FieldCapability).readonly(),
    /** Activities only: the most links of each type on one record. An absent type has no limit. */
    maxLinks: z.partialRecord(ObjectType, z.number().int().nonnegative()).readonly().exactOptional(),
    /** Present when `delete` is supported. */
    deletion: z.enum(['recoverable', 'permanent']).exactOptional(),
    /** How many days back `listDeleted` reaches. */
    deletedWindowDays: z.number().int().positive().exactOptional(),
    /** Tasks only: the kinds of `due` a write may give. Absent: any kind. */
    dueKinds: z.tuple([DueKind], DueKind).readonly().exactOptional(),
    /** Activities only: the unit every moment a write gives must fall on, in UTC. Absent: any moment. */
    timePrecision: z.enum(['day', 'minute']).exactOptional(),
    /** Leads only: what `convert` requires. */
    convertRequires: z
      .array(z.enum(['deal', 'deal.closeDate']))
      .readonly()
      .exactOptional(),
  })
  .readonly();
export type ObjectCapabilities = z.infer<typeof ObjectCapabilities>;

export const ChangeKind = z.enum(['created', 'updated', 'deleted', 'restored', 'merged']);
export type ChangeKind = z.infer<typeof ChangeKind>;

/** The kinds of change a CRM reports, by object. An absent object reports none. */
export const ChangeKinds = z.partialRecord(ObjectType, z.array(ChangeKind).min(1).readonly()).readonly();
export type ChangeKinds = z.infer<typeof ChangeKinds>;

/** What one connection supports. An absent object supports nothing. */
export const Capabilities = z
  .strictObject({
    objects: z.partialRecord(ObjectType, ObjectCapabilities).readonly(),
    /** The changes that `changes.watch` can report. Absent when there are none. */
    changes: ChangeKinds.exactOptional(),
  })
  .readonly();
export type Capabilities = z.infer<typeof Capabilities>;
