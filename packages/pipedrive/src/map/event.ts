// What a Pipedrive webhook says has changed, written from:
// https://pipedrive.readme.io/docs/guide-for-webhooks-v2 (supported object types, actions, merged_to_id)
import type { ObjectType } from '@gimble/server';
import type { VendorChange } from '@gimble/server/connector';
import type { VendorEvent } from '../vendor/event.js';
import { kindOf } from './activity.js';
import { entry } from './record.js';
import { v2Instant } from './time.js';

type Change = Pick<VendorChange, 'objectType' | 'id' | 'change' | 'mergedInto'>;

/** The entities to subscribe to for each unified object. A pipeline changes when one of its stages does. */
export const entitiesOf: Readonly<Record<ObjectType, readonly string[]>> = {
  user: ['user'],
  company: ['organization'],
  contact: ['person'],
  deal: ['deal'],
  lead: ['lead'],
  pipeline: ['pipeline', 'stage'],
  task: ['activity'],
  call: ['activity'],
  meeting: ['activity'],
  note: ['note'],
  email: [],
};

/** The objects whose entity becomes one record with the same id. */
const direct: Readonly<Record<string, ObjectType>> = {
  user: 'user',
  organization: 'company',
  person: 'contact',
  deal: 'deal',
  lead: 'lead',
  pipeline: 'pipeline',
  note: 'note',
};

const changes = { create: 'created', change: 'updated', delete: 'deleted' } as const;

/** One activity. When its type changed to another kind, the old record is gone and a new one is there. */
function activityChanges({ meta: { action, entity_id: id }, data, previous }: VendorEvent): readonly Change[] {
  const objectType = kindOf(data?.type ?? previous?.type);
  const before = action === 'change' && previous?.type ? kindOf(previous.type) : objectType;
  if (before === objectType) return [{ objectType, id, change: changes[action] }];
  return [
    { objectType: before, id, change: 'deleted' },
    { objectType, id, change: 'created' },
  ];
}

/** The pipelines that a stage is in, and was in before it changed. */
function stageChanges({ data, previous }: VendorEvent): readonly Change[] {
  const pipelines = new Set([previous?.pipeline_id, data?.pipeline_id]);
  return [...pipelines].flatMap((id) => (id ? [{ objectType: 'pipeline', id, change: 'updated' }] : []));
}

function changesIn(event: VendorEvent): readonly Change[] {
  const { action, entity, entity_id: id, merged_to_id: mergedInto } = event.meta;
  if (entity === 'activity') return activityChanges(event);
  if (entity === 'stage') return stageChanges(event);
  const objectType = Object.hasOwn(direct, entity) ? direct[entity] : undefined;
  if (objectType === undefined) return [];
  if (action === 'delete' && mergedInto) return [{ objectType, id, change: 'merged', mergedInto }];
  return [{ objectType, id, change: changes[action] }];
}

/** The unified changes of one webhook. One about something the connector has no object for gives none. */
export function changesOf(event: VendorEvent): readonly VendorChange[] {
  const { company_id: tenantId, timestamp } = event.meta;
  const at = entry('at', v2Instant(timestamp));
  return changesIn(event).map((change) => ({ tenantId, ...change, ...at }));
}
