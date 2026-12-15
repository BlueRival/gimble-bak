import { z } from 'zod';
import { RemoteId } from './primitives.js';
import { RecordRef } from './shared.js';

export const ErrorCode = z.enum([
  /** The input does not match the unified schema or the fields of the tenant. */
  'validation_failed',
  /** This connection does not offer this operation or field. The capabilities say so. */
  'unsupported',
  /** The user must sign in again. */
  'auth_required',
  /** The role or profile of the user, or the granted access, does not allow it. */
  'permission_denied',
  /** The edition or plan of the CRM account does not allow it. */
  'plan_restricted',
  'not_found',
  /** The record changed since `expectedVersion` was read. */
  'conflict',
  /** The CRM refused the record as a duplicate. */
  'duplicate',
  /** The CRM refused the write for a business rule. */
  'rejected',
  /** A short-term request limit was reached. */
  'rate_limited',
  /** A daily or monthly request limit was reached. */
  'quota_exhausted',
  /** The CRM could not be reached, or the `update` function of the application failed. */
  'unavailable',
  'timeout',
  /** The handle was closed. */
  'aborted',
  /** The response of the CRM could not be understood. */
  'response_invalid',
  /** A bug in Trailboss or in a connector. */
  'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const Issue = z.strictObject({ path: z.string(), message: z.string() }).readonly();
export type Issue = z.infer<typeof Issue>;

/** What an error says about the failure itself, without where and when it happened. */
export const errorDetails = {
  code: ErrorCode,
  /** A plain sentence for the developer of the application. */
  message: z.string().min(1),
  /** Whether the same call can succeed later. */
  retryable: z.boolean(),
  retryAfterMs: z.number().int().nonnegative().exactOptional(),
  issues: z.array(Issue).readonly().exactOptional(),
  /** The ids of the records the CRM says this one duplicates. */
  duplicateOf: z.array(RemoteId).readonly().exactOptional(),
  /** The records an operation created before it failed part way. */
  partial: z.array(RecordRef).readonly().exactOptional(),
};

export const CrmError = z
  .strictObject({
    ...errorDetails,
    /** A random id. The log of the operator has the details under the same id. */
    reference: z.string().min(1),
    /** The id the application passed to `connect`. */
    connectionId: z.string().exactOptional(),
    /** The operation that failed, such as "deal.create". */
    operation: z.string().exactOptional(),
  })
  .readonly();
export type CrmError = z.infer<typeof CrmError>;
