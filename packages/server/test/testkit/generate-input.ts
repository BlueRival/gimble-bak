/** Inputs for generate tests: references, field definitions of every type, and a connection that writes every field. */
import { type FieldCapability, FieldDefinition, RemoteId } from '@gimble/server';
import { unifiedFields } from '@gimble/server/connector';
import type { GenerateInput } from '../../src/testkit/generate.js';
import type { WritableType } from '../../src/testkit/makers.js';
import { features, field } from './mock-connector.js';

const id = (text: string) => RemoteId.parse(text);
export const refs = {
  users: [id('u1'), id('u2')],
  records: [
    { objectType: 'company' as const, id: id('c1') },
    { objectType: 'contact' as const, id: id('p1') },
    { objectType: 'deal' as const, id: id('d1') },
  ],
  pipelines: [
    {
      id: id('sales'),
      stages: [
        { id: id('s1'), name: 'New', order: 0, outcome: 'open' as const, status: 'active' as const },
        { id: id('s2'), name: 'Old', order: 1, outcome: 'open' as const, status: 'archived' as const },
      ],
    },
    {
      id: id('other'),
      stages: [{ id: id('o1'), name: 'New', order: 0, outcome: 'open' as const, status: 'active' as const }],
    },
  ],
};

export function everyField(objectType: WritableType, change: Partial<FieldCapability> = {}) {
  return Object.fromEntries(unifiedFields(objectType).map((name) => [name, { ...field(), ...change }]));
}

type DefinitionChanges = Omit<Partial<FieldDefinition>, 'key'> & Pick<FieldDefinition, 'type'> & { key: string };

export const definition = (changes: DefinitionChanges) =>
  FieldDefinition.parse({
    objectType: 'company',
    label: changes.key,
    custom: true,
    required: false,
    readOnly: false,
    ...changes,
  });

export const options = (...keys: string[]) =>
  keys.map((key, order) => ({ key, label: key, active: key !== 'gone', order }));

export const customDefinitions = [
  definition({ key: 'notes_x', type: 'text', maxLength: 12 }),
  definition({ key: 'size_x', type: 'number', decimals: 0 }),
  definition({ key: 'tier_x', type: 'enum', options: options('gold', 'gone') }),
  definition({ key: 'tags_x', type: 'multi_enum', options: options('a', 'b', 'gone') }),
  definition({ key: 'vip_x', type: 'boolean', required: true }),
  definition({ key: 'link_x', type: 'reference', referenceTo: ['deal'] }),
];

const otherTypes = (['textarea', 'percent', 'money', 'date', 'datetime', 'email', 'phone', 'url', 'user'] as const).map(
  (type) => definition({ key: `${type}_x`, type }),
);

export const everyDefinition = [...customDefinitions, ...otherTypes];

export const forType = (definitions: readonly FieldDefinition[], objectType: WritableType) =>
  definitions.map((each) => ({ ...each, objectType }));

/** Every unified field writable, built once per object: the 1000-seed test would otherwise rebuild it per seed. */
const writableAll = (objectType: WritableType) => ({ ...features({ fields: everyField(objectType) }), operations: [] });
const allWritable: Readonly<Record<WritableType, ReturnType<typeof writableAll>>> = {
  company: writableAll('company'),
  contact: writableAll('contact'),
  lead: writableAll('lead'),
  deal: writableAll('deal'),
  task: writableAll('task'),
  call: writableAll('call'),
  meeting: writableAll('meeting'),
  note: writableAll('note'),
  email: writableAll('email'),
};

export function input(objectType: WritableType, changes: Partial<GenerateInput> = {}): GenerateInput {
  return {
    objectType,
    capabilities: allWritable[objectType],
    fields: customDefinitions.map((each) => ({ ...each, objectType })),
    seed: 7,
    now: Date.UTC(2026, 5, 1, 12, 30, 15, 250),
    refs,
    tag: 'gk-run1',
    ...changes,
  };
}
