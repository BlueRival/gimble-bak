import { FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { queueDefinition, queueKey, queueOwned } from '../../src/map/queue.js';
import type { Owner } from '../../src/vendor/owner.js';

const owner = (id: string, type: string, names: Partial<Owner> = {}): Owner => ({
  id,
  type,
  archived: false,
  ...names,
});
const owners = [
  owner('5', 'PERSON', { firstName: 'Ada' }),
  owner('9', 'QUEUE', { firstName: 'Inbound', lastName: 'leads' }),
  owner('11', 'QUEUE'),
];

describe('queueDefinition', () => {
  it('lists the queues as options of a read-only field, named by their names or else by their ids', () => {
    expect(queueDefinition('company', owners)).toEqual(
      FieldDefinition.parse({
        objectType: 'company',
        key: queueKey,
        label: 'Owner queue',
        type: 'enum',
        custom: false,
        required: false,
        readOnly: true,
        options: [
          { key: '9', label: 'Inbound leads', active: true },
          { key: '11', label: '11', active: true },
        ],
      }),
    );
  });
});

describe('queueOwned', () => {
  const view = (definitions: readonly FieldDefinition[]) => ({ definitions, settings: TenantSettings.parse({}) });
  const record = (ownerId: string) => ({ id: '1', properties: { name: 'A', hubspot_owner_id: ownerId } });
  const queues = view([queueDefinition('company', owners)]);

  it('moves an owner that is a queue from the owner property to the queue field', () => {
    expect(queueOwned(record('9'), queues)).toEqual({ id: '1', properties: { name: 'A', [queueKey]: '9' } });
  });

  it('keeps an owner that is a person', () => {
    expect(queueOwned(record('5'), queues)).toEqual(record('5'));
  });

  it('keeps every owner when the object has no queue field', () => {
    expect(queueOwned(record('9'), view([]))).toEqual(record('9'));
  });

  it('keeps a record that has no owner', () => {
    const unowned = { id: '1', properties: { name: 'A' } };
    expect(queueOwned(unowned, queues)).toEqual(unowned);
  });
});
