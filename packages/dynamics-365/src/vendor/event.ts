// The shapes of webhook registrations and of what a webhook sends, from:
// reference/entities/sdkmessagefilter (primaryobjecttypecode; sdkmessageid)
// use-webhooks (the body: MessageName, PrimaryEntityName, PrimaryEntityId, OrganizationId, OperationCreatedOn)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { z } from 'zod';
import { Id } from './record.js';

/** A message, such as `Create`, that a table can send. */
export const MessageFilter = z.looseObject({
  sdkmessagefilterid: Id,
  primaryobjecttypecode: z.string(),
  sdkmessageid: z.looseObject({ sdkmessageid: Id, name: z.string() }),
});
export type MessageFilter = z.infer<typeof MessageFilter>;

export const VendorEvent = z.looseObject({
  MessageName: z.string(),
  PrimaryEntityName: z.string(),
  PrimaryEntityId: Id,
  OrganizationId: Id,
  /** Such as `/Date(1506409448000-0700)/`: milliseconds since 1970 in UTC, and the offset of a time zone. */
  OperationCreatedOn: z.string().nullish(),
});
