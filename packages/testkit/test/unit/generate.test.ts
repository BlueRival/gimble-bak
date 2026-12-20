import {
  CallCreate,
  CallUpdate,
  CompanyCreate,
  CompanyUpdate,
  ContactCreate,
  ContactUpdate,
  DealCreate,
  DealUpdate,
  type FieldCapability,
  CustomFieldWrite,
  FieldDefinition,
  LeadCreate,
  LeadUpdate,
  LoggedEmailCreate,
  LoggedEmailUpdate,
  MeetingCreate,
  MeetingUpdate,
  NoteCreate,
  NoteUpdate,
  RemoteId,
  TaskCreate,
  TaskUpdate,
  UpdateOptions,
} from 'gimble';
import { type JsonObject, optionalFields, unifiedFields } from 'gimble/connector';
import { describe, expect, test } from 'vitest';
import { generate, type GenerateInput } from '../../src/generate.js';
import type { WritableType } from '../../src/makers.js';
import { features, field } from '../mock-connector.js';

const schemas = {
  company: [CompanyCreate, CompanyUpdate],
  contact: [ContactCreate, ContactUpdate],
  lead: [LeadCreate, LeadUpdate],
  deal: [DealCreate, DealUpdate],
  task: [TaskCreate, TaskUpdate],
  call: [CallCreate, CallUpdate],
  meeting: [MeetingCreate, MeetingUpdate],
  note: [NoteCreate, NoteUpdate],
  email: [LoggedEmailCreate, LoggedEmailUpdate],
} as const;

const types = ['company', 'contact', 'lead', 'deal', 'task', 'call', 'meeting', 'note', 'email'] as const;

const id = (text: string) => RemoteId.parse(text);
const refs = {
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

function everyField(objectType: WritableType, change: Partial<FieldCapability> = {}) {
  return Object.fromEntries(unifiedFields(objectType).map((name) => [name, { ...field(), ...change }]));
}

type DefinitionChanges = Omit<Partial<FieldDefinition>, 'key'> & Pick<FieldDefinition, 'type'> & { key: string };

const definition = (changes: DefinitionChanges) =>
  FieldDefinition.parse({
    objectType: 'company',
    label: changes.key,
    custom: true,
    required: false,
    readOnly: false,
    ...changes,
  });

const options = (...keys: string[]) => keys.map((key, order) => ({ key, label: key, active: key !== 'gone', order }));

const customDefinitions = [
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

const everyDefinition = [...customDefinitions, ...otherTypes];

const forType = (definitions: readonly FieldDefinition[], objectType: WritableType) =>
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

function input(objectType: WritableType, changes: Partial<GenerateInput> = {}): GenerateInput {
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

const custom = (record: JsonObject) => new Map(Object.entries(CustomFieldWrite.parse(record['customFields'] ?? {})));

describe('generate', () => {
  test('one seed always gives the same records, and another seed different ones', () => {
    expect(generate(input('deal'))).toEqual(generate(input('deal')));
    expect(generate(input('deal', { seed: 8 }))).not.toEqual(generate(input('deal')));
  });

  test('every record of 1000 seeds passes the write schemas, in both profiles, for every object', () => {
    // Each seed gets a third of the custom definitions: seed % 27 walks every object with every third, both profiles.
    const thirds = [0, 1, 2].map((third) => everyDefinition.filter((_, index) => index % 3 === third));
    const cases = thirds.flatMap((third) =>
      types.map((objectType) => ({
        objectType,
        fields: forType(third, objectType),
        optional: optionalFields(objectType),
      })),
    );
    const problems: string[] = [];
    for (let seed = 0; seed < 1000; seed += 1) {
      const each = cases[seed % cases.length];
      if (each === undefined) continue;
      const { objectType, fields, optional } = each;
      const profile = seed % 2 === 0 ? 'plain' : 'hard';
      const made = generate(input(objectType, { seed, profile, fields }));
      const [create, update] = schemas[objectType];
      const created = create.safeParse(made.create);
      const checks = {
        create: created.success,
        customFields: Object.keys(created.data?.customFields ?? {}).length === fields.length,
        update: update.safeParse(made.update.changes).success,
        options: UpdateOptions.safeParse({ clear: made.update.clear }).success,
        clear: made.update.clear.every((name) => optional.includes(name)),
        nonEmpty: Object.keys(made.update.changes).length + made.update.clear.length > 0,
      };
      const failed = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
      if (failed.length > 0) problems.push(`seed ${String(seed)} ${objectType}: ${failed.join(', ')}`);
    }
    expect(problems).toEqual([]);
  });

  test('writes only the fields the connection lists as writable in each phase', () => {
    const fields = { name: field(), website: { ...field(), writable: 'create_only' as const } };
    const made = generate(input('company', { capabilities: { ...features({ fields }), operations: [] }, fields: [] }));
    expect(Object.keys(made.create).sort()).toEqual(['name', 'website']);
    expect(Object.keys(made.update.changes)).toEqual(['name']);
  });

  test('custom fields: only writable ones of the object, and none when the object has no custom fields', () => {
    const skipped = [
      definition({ key: 'ro_x', type: 'text', readOnly: true }),
      definition({ key: 'odd_x', type: 'unsupported' }),
      definition({ key: 'other_x', type: 'text', objectType: 'deal' }),
    ];
    const made = generate(input('company', { fields: [...customDefinitions, ...skipped] }));
    const written = ['link_x', 'notes_x', 'size_x', 'tags_x', 'tier_x', 'vip_x'];
    expect([...custom(made.create).keys()].sort()).toEqual(written);
    const without = { ...features({ customFields: false, fields: everyField('company') }), operations: [] };
    expect(generate(input('company', { capabilities: without })).create).not.toHaveProperty('customFields');
  });

  test('values fit their definitions: length, decimals, active options and the objects a reference may name', () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const values = custom(generate(input('company', { seed, profile: seed % 2 === 0 ? 'plain' : 'hard' })).create);
      expect(values.get('notes_x')).toMatchObject({ value: expect.stringMatching(/^.{1,12}$/u) });
      expect(values.get('size_x')).toMatchObject({ value: expect.stringMatching(/^-?[0-9]+$/u) });
      expect(values.get('tier_x')).toEqual({ type: 'enum', value: 'gold' });
      expect(values.get('tags_x')).toMatchObject({ value: expect.not.arrayContaining(['gone']) });
      expect(values.get('link_x')).toEqual({ type: 'reference', value: { objectType: 'deal', id: 'd1' } });
    }
  });

  test('a unified field backed by a definition keeps to its length and options, with the tag kept whole', () => {
    const fields = (seed: number) => [
      definition({ key: 'Name', type: 'text', custom: false, unifiedField: 'name', maxLength: seed % 5 ? 20 : 7 }),
      definition({ key: 'Industry', type: 'enum', custom: false, unifiedField: 'industry', options: options('it') }),
    ];
    for (let seed = 0; seed < 50; seed += 1) {
      const made = generate(input('company', { seed, fields: fields(seed) })).create;
      expect(made['name']).toMatch(seed % 5 === 0 ? /^gk-run1$/u : /^.{1,12} gk-run1$/u);
      expect(made['industry']).toBe('it');
    }
  });

  test('leaves out a field that has nothing it may hold, such as a reference with no record to point at', () => {
    const { refs: _, ...noRefs } = input('deal');
    const made = generate(noRefs);
    for (const name of ['ownerId', 'companyId', 'pipelineId', 'stageId', 'contactIds']) {
      expect(made.create).not.toHaveProperty(name);
    }
    expect(custom(made.create).has('link_x')).toBe(false);
    const { refs: __, ...task } = input('task');
    expect(Object.keys(generate(task).create)).toContain('subject');
    expect(generate(task).create).not.toHaveProperty('links');
  });

  test('skips an option field with no active option; a reference with no limit may name any type', () => {
    const fields = [
      definition({ key: 'none_x', type: 'multi_enum', options: options('gone') }),
      definition({ key: 'bare_x', type: 'enum' }),
      definition({ key: 'any_x', type: 'reference' }),
    ];
    const made = custom(generate(input('company', { fields })).create);
    expect([...made.keys()]).toEqual(['any_x']);
    expect(refs.records.map((value) => ({ type: 'reference', value }))).toContainEqual(made.get('any_x'));
  });

  test('a deal stage is an active stage of the pipeline the deal names', () => {
    for (let seed = 0; seed < 100; seed += 1) {
      const made = generate(input('deal', { seed })).create;
      const stages = refs.pipelines.find((each) => each.id === made['pipelineId'])?.stages ?? [];
      expect(stages.filter((each) => each.status === 'active').map((each) => each.id)).toContain(made['stageId']);
    }
  });

  test('a boolean the update writes is the other value from the one created', () => {
    for (let seed = 0; seed < 50; seed += 1) {
      const made = generate(input('task', { seed, profile: 'hard' }));
      expect(made.update.changes['done']).toBe(!made.create['done']);
      const created = custom(made.create).get('vip_x');
      expect(custom(made.update.changes).get('vip_x')).not.toEqual(created);
      expect(created).toMatchObject({ type: 'boolean' });
    }
  });

  test('hard profile: the update empties every optional field it may, and no required custom field', () => {
    const fields = { ...everyField('company'), domain: { ...field(), clearable: false } };
    const capabilities = { ...features({ fields }), operations: [] };
    const made = generate(input('company', { profile: 'hard', capabilities }));
    const clearable = optionalFields('company').filter((name) => name !== 'domain');
    expect([...made.update.clear].sort()).toEqual([...clearable].sort());
    expect(custom(made.update.changes).get('notes_x')).toEqual({ type: 'clear' });
    expect(custom(made.update.changes).get('tier_x')).toEqual({ type: 'clear' });
    expect(custom(made.update.changes).get('vip_x')).toMatchObject({ type: 'boolean' });
  });
});
