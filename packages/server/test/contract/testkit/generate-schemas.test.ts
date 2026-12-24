import {
  CallCreate,
  CallUpdate,
  CompanyCreate,
  CompanyUpdate,
  ContactCreate,
  ContactUpdate,
  DealCreate,
  DealUpdate,
  LeadCreate,
  LeadUpdate,
  LoggedEmailCreate,
  LoggedEmailUpdate,
  MeetingCreate,
  MeetingUpdate,
  NoteCreate,
  NoteUpdate,
  TaskCreate,
  TaskUpdate,
  UpdateOptions,
} from '@gimble/server';
import { optionalFields } from '@gimble/server/connector';
import { describe, expect, test } from 'vitest';
import { generate } from '../../../src/testkit/generate.js';
import { everyDefinition, forType, input } from '../../testkit/generate-input.js';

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

describe('generate', () => {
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
      const failed = Object.entries(checks)
        .filter(([, passed]) => !passed)
        .map(([name]) => name);
      if (failed.length > 0) problems.push(`seed ${String(seed)} ${objectType}: ${failed.join(', ')}`);
    }
    expect(problems).toEqual([]);
  });
});
