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
