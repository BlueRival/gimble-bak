// What a HubSpot event says has changed, written from:
// https://developers.hubspot.com/docs/api-reference/latest/webhooks/guide (classic subscription types; "the webhook
// will fire two events for both sides of the association"; newObjectId "The ID of the record after the merge")
// https://developers.hubspot.com/docs/apps/legacy-apps/public-apps/create-generic-webhook-subscriptions (`object.*`)
// https://developers.hubspot.com/docs/api-reference/latest/crm/understanding-the-crm (object type ids)
import type { ObjectType } from '@gimble/server';
import type { VendorChange } from '@gimble/server/connector';
import type { VendorEvent } from '../vendor/event.js';

type Change = Pick<VendorChange, 'id' | 'change' | 'mergedInto'>;

/** The unified object of each object type id, and of the names that classic events begin with. */
const objects: Readonly<Record<string, ObjectType>> = {
  '0-1': 'contact',
  contact: 'contact',
  '0-2': 'company',
  company: 'company',
  '0-3': 'deal',
  deal: 'deal',
  '0-136': 'lead',
  '0-27': 'task',
  '0-48': 'call',
  '0-47': 'meeting',
  '0-46': 'note',
  '0-49': 'email',
};

/** What each event means for the record it names. */
const kinds: Readonly<Record<string, Exclude<VendorChange['change'], 'merged'>>> = {
  creation: 'created',
  propertyChange: 'updated',
  associationChange: 'updated',
  deletion: 'deleted',
  privacyDeletion: 'deleted',
  restore: 'restored',
};

/** The records that became a part of another, and the one that is left, which changed. */
function mergeChanges({ primaryObjectId, mergedObjectIds, newObjectId }: VendorEvent): readonly Change[] {
  const winner = newObjectId ?? primaryObjectId;
  if (!winner) return [];
  const gone = new Set([...(mergedObjectIds ?? []), primaryObjectId ?? winner]);
  gone.delete(winner);
  const merged = [...gone].map((id) => ({ id, change: 'merged', mergedInto: winner }) as const);
  return [...merged, { id: winner, change: 'updated' }];
}

function changesIn(event: VendorEvent, action: string): readonly Change[] {
  if (action === 'merge') return mergeChanges(event);
  const change = Object.hasOwn(kinds, action) ? kinds[action] : undefined;
  const id = event.objectId ?? event.fromObjectId;
  return change === undefined || !id ? [] : [{ id, change }];
}

/** The unified object of an `object.*` event, or of a classic one, whose type begins with its name. */
function objectOf({ objectTypeId, fromObjectTypeId }: VendorEvent, prefix: string): ObjectType | undefined {
  const type = prefix === 'object' ? (objectTypeId ?? fromObjectTypeId ?? '') : prefix;
  return Object.hasOwn(objects, type) ? objects[type] : undefined;
}

/** The unified changes of one event. One about something the connector has no object for gives none. */
export function changesOf(event: VendorEvent): readonly VendorChange[] {
  const { portalId: tenantId, occurredAt, subscriptionType, eventType } = event;
  const [prefix = '', action = ''] = (subscriptionType ?? eventType ?? '').split('.');
  const objectType = objectOf(event, prefix);
  if (objectType === undefined) return [];
  const at = typeof occurredAt === 'number' ? { at: new Date(occurredAt).toISOString() } : {};
  return changesIn(event, action).map((change) => ({ tenantId, objectType, ...change, ...at }));
}
