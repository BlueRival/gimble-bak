import { z } from 'zod';
import { Attributes } from './connection.js';
import { ChangeKind, ObjectType } from './operations.js';
import { ConnectorId, Instant, RemoteId, TenantId, WatchId } from './primitives.js';

/** One record that changed at the CRM. It says which record, not what is in it: read the record to know that. */
export const RecordChange = z
  .strictObject({
    /** The account the record is in, as in the summary of its connection. */
    tenantId: TenantId,
    objectType: ObjectType,
    id: RemoteId,
    change: ChangeKind,
    /** The record that this one became a part of. Present when `change` is `merged`, and only then. */
    mergedInto: RemoteId.exactOptional(),
    /** When the record changed. Absent when the CRM does not say. */
    at: Instant.exactOptional(),
  })
  .refine(({ change, mergedInto }) => (change === 'merged') === (mergedInto !== undefined), {
    path: ['mergedInto'],
    error: 'A merged record names the record it became a part of, and no other change does.',
  })
  .readonly();
export type RecordChange = z.infer<typeof RecordChange>;

/** What `watch` takes. */
export const WatchInput = z
  .strictObject({
    /** The public address of the application that receives the changes. Gimble adds the id of the watch to it. */
    address: z.url({ protocol: /^https$/, error: 'Give a full address that starts with https.' }),
    objectTypes: z.array(ObjectType).min(1).readonly(),
    /** The saved watch that this one takes the place of. It is stopped once the new one runs. */
    replaces: z.string().exactOptional(),
  })
  .readonly();
export type WatchInput = z.infer<typeof WatchInput>;

/** One thing a person must do at the CRM before a watch works. The texts are to show to that person. */
export const WatchStep = z
  .strictObject({
    text: z.string().min(1),
    /** What to enter, as it stands. One of the values can be the secret of the watch. */
    values: z.array(z.strictObject({ label: z.string().min(1), value: z.string() }).readonly()).readonly(),
  })
  .readonly();
export type WatchStep = z.infer<typeof WatchStep>;

/** What is inside a `SavedWatch`. */
export const WatchData = z
  .strictObject({
    format: z.literal(1),
    connectorId: ConnectorId,
    watchId: WatchId,
    tenantId: TenantId,
    objectTypes: z.array(ObjectType).min(1).readonly(),
    secret: z.string().min(1),
    attributes: Attributes,
  })
  .readonly();
export type WatchData = z.infer<typeof WatchData>;
