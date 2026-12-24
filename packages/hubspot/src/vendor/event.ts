// One event of a HubSpot webhook, from:
// https://developers.hubspot.com/docs/api-reference/latest/webhooks/guide (the classic events, such as
// `contact.creation`: objectId, portalId, occurredAt in milliseconds, primaryObjectId, mergedObjectIds, newObjectId,
// fromObjectId. The table names `subscriptionType`, and the sample has `eventType` in its place: both are read.)
// https://developers.hubspot.com/docs/apps/legacy-apps/public-apps/create-generic-webhook-subscriptions (the events
// `object.*`: objectTypeId, fromObjectTypeId)
import { z } from 'zod';

const id = z.union([z.string().min(1), z.number().int()]).transform(String);
/** The last moment of the year 9999. */
const latest = 253_402_300_799_999;

export const VendorEvent = z.looseObject({
  subscriptionType: z.string().nullish(),
  eventType: z.string().nullish(),
  portalId: id,
  objectId: id.nullish(),
  objectTypeId: id.nullish(),
  occurredAt: z.number().int().min(0).max(latest).nullish(),
  primaryObjectId: id.nullish(),
  mergedObjectIds: z.array(id).nullish(),
  newObjectId: id.nullish(),
  fromObjectId: id.nullish(),
  fromObjectTypeId: id.nullish(),
});
export type VendorEvent = z.infer<typeof VendorEvent>;
