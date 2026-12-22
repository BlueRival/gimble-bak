import { z } from 'zod';
import {
  Call,
  CallCreate,
  CallUpdate,
  LoggedEmail,
  LoggedEmailCreate,
  LoggedEmailUpdate,
  Meeting,
  MeetingCreate,
  MeetingUpdate,
  Note,
  NoteCreate,
  NoteUpdate,
  Task,
  TaskCreate,
  TaskUpdate,
} from '../model/activities.js';
import { Deal, DealCreate, DealUpdate, Pipeline } from '../model/deals.js';
import type { ObjectType } from '../model/operations.js';
import {
  Company,
  CompanyCreate,
  CompanyUpdate,
  Contact,
  ContactCreate,
  ContactUpdate,
  Lead,
  LeadCreate,
  LeadUpdate,
  User,
} from '../model/people.js';
import { recordMeta } from '../model/shared.js';

/** The schemas of every object type. `z.never()` marks what cannot be written. */
export const objectSchemas = {
  user: { read: User, create: z.never(), update: z.never() },
  company: { read: Company, create: CompanyCreate, update: CompanyUpdate },
  contact: { read: Contact, create: ContactCreate, update: ContactUpdate },
  lead: { read: Lead, create: LeadCreate, update: LeadUpdate },
  deal: { read: Deal, create: DealCreate, update: DealUpdate },
  pipeline: { read: Pipeline, create: z.never(), update: z.never() },
  task: { read: Task, create: TaskCreate, update: TaskUpdate },
  call: { read: Call, create: CallCreate, update: CallUpdate },
  meeting: { read: Meeting, create: MeetingCreate, update: MeetingUpdate },
  note: { read: Note, create: NoteCreate, update: NoteUpdate },
  email: { read: LoggedEmail, create: LoggedEmailCreate, update: LoggedEmailUpdate },
} as const satisfies Record<ObjectType, Readonly<Record<'read' | 'create' | 'update', z.ZodType>>>;

type Schemas = typeof objectSchemas;
export type RecordOf<K extends ObjectType> = z.infer<Schemas[K]['read']>;
export type CreateOf<K extends ObjectType> = z.infer<Schemas[K]['create']>;
export type UpdateOf<K extends ObjectType> = z.infer<Schemas[K]['update']>;

/** The names of the unified fields of an object, as `unifiedFields` lists them. */
export type UnifiedField<K extends ObjectType> = Exclude<keyof RecordOf<K>, keyof typeof recordMeta>;

function unifiedShape(objectType: ObjectType): readonly (readonly [string, z.ZodType])[] {
  const entries = Object.entries(objectSchemas[objectType].read.unwrap().shape);
  return entries.filter(([name]) => !Object.hasOwn(recordMeta, name));
}

/** The names of the unified fields of an object: every key of its record except what every record carries. */
export function unifiedFields(objectType: ObjectType): readonly string[] {
  return unifiedShape(objectType).map(([name]) => name);
}

/** The names of the unified fields a record of the type can be without: the only fields an update may empty. */
export function optionalFields(objectType: ObjectType): readonly string[] {
  return unifiedShape(objectType)
    .filter(([, schema]) => schema instanceof z.ZodExactOptional)
    .map(([name]) => name);
}
