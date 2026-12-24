// Records owned by a queue. A queue is an owner, not a user, so it is read into a field of its own. Written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owners
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/guide
import { FieldDefinition, type ObjectType } from '@gimble/server';
import type { VendorRecord } from '../vendor/record.js';
import type { Owner } from '../vendor/owner.js';
import type { View } from './record.js';

/** The property that holds the owner of a record. */
export const ownerProperty = 'hubspot_owner_id';
/** The key of the field that holds the queue a record is assigned to. HubSpot has no property of this name. */
export const queueKey = 'owner_queue';

/** HubSpot does not say which field holds a queue's name, so the names are joined, and the id stands in for none. */
const labelOf = ({ id, firstName = '', lastName = '' }: Owner) => `${firstName} ${lastName}`.trim() || id;

/** The read-only field whose options are the queues among the owners. */
export function queueDefinition(objectType: ObjectType, owners: readonly Owner[]): FieldDefinition {
  const options = owners
    .filter(({ type }) => type === 'QUEUE')
    .map((owner) => ({ key: owner.id, label: labelOf(owner), active: true }));
  return FieldDefinition.parse({
    objectType,
    key: queueKey,
    label: 'Owner queue',
    type: 'enum',
    custom: false,
    required: false,
    readOnly: true,
    options,
  });
}

/** The record, with an owner that is a queue moved from the owner property to the queue field. */
export function queueOwned(record: VendorRecord, { definitions }: View): VendorRecord {
  const owner = record.properties[ownerProperty];
  const queues = definitions.find(({ key }) => key === queueKey)?.options ?? [];
  if (owner === undefined || owner === null || !queues.some(({ key }) => key === owner)) return record;
  const { [ownerProperty]: _moved, ...rest } = record.properties;
  return { ...record, properties: { ...rest, [queueKey]: owner } };
}
