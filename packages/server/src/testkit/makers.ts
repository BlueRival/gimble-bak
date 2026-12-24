import { DueKind } from '../index.js';
import type {
  Address,
  Due,
  EmailAddress,
  MeetingAttendee,
  ObjectType,
  PhoneNumber,
  RecordRef,
  RemoteId,
} from '../index.js';
import type { CreateOf } from '../connector.js';
import {
  activeKeys,
  type Context,
  count,
  decimal,
  email,
  fit,
  flip,
  instant,
  instantAt,
  instantMs,
  lengthOf,
  localDate,
  maybe,
  personName,
  phone,
  reference,
  sentence,
  tagged,
  text,
  unitMs,
  url,
  user,
} from './values.js';
import {
  adjectives,
  cities,
  companyKinds,
  companyWords,
  firstNames,
  hardNames,
  lastNames,
  nouns,
  streets,
} from './words.js';

// One table of value makers for the unified fields. The schemas in core give each field its shape; this table only
// chooses sample values. The mapped type makes the compiler fail when a unified field has no maker.

/** The object types an application can write. */
export type WritableType = Exclude<ObjectType, 'user' | 'pipeline'>;

/** Makes a value for one field, or undefined when there is nothing it may hold, such as a reference with no record. */
type Maker<T> = (ctx: Context) => T | undefined;

type MakersOf<T> = { readonly [F in Exclude<keyof T, 'customFields'>]-?: Maker<Exclude<T[F], undefined>> };

type MakerTable = { readonly [K in WritableType]: MakersOf<CreateOf<K>> };

const meetingMs = 30 * 60_000;
const linkTypes = ['company', 'contact', 'lead', 'deal'] as const;

function recordOf(objectType: ObjectType): Maker<RemoteId> {
  return (ctx) => reference(ctx, [objectType])?.id;
}

/** A word list value: an option key when the field has options, else a short word. */
function vocabulary(ctx: Context): string | undefined {
  if (ctx.definition?.options !== undefined) return maybe(ctx.random, activeKeys(ctx.definition));
  return fit(ctx.random.pick(nouns), lengthOf(ctx));
}

function companyName(ctx: Context): string {
  const first = ctx.profile === 'hard' ? ctx.random.pick(hardNames) : ctx.random.pick(companyWords);
  return `${first} ${ctx.random.pick(companyKinds)}`;
}

function street({ random }: Context): string {
  return `${10 + random.int(990)} ${random.pick(streets)} Street`;
}

const emails = (ctx: Context): readonly EmailAddress[] => [{ address: email(ctx), kind: 'work', primary: true }];
const phones = (ctx: Context): readonly PhoneNumber[] => [{ number: phone(ctx), kind: 'work', primary: true }];
const addresses = (ctx: Context): readonly Address[] => [
  {
    kind: 'mailing',
    line1: street(ctx),
    city: ctx.random.pick(cities),
    postalCode: String(10_000 + ctx.random.int(90_000)),
  },
];

const contactPoints = { emails, phones, addresses };

function links(ctx: Context): readonly RecordRef[] | undefined {
  const allowed = linkTypes.filter((type) => ctx.capabilities.maxLinks?.[type] !== 0);
  const link = reference(ctx, allowed);
  return link === undefined ? undefined : [link];
}

const activity = {
  subject: (ctx: Context) => tagged(ctx, sentence(ctx)),
  body: text,
  bodyHtml: (ctx: Context) => `<p>${sentence(ctx)}</p>`,
  ownerId: user,
  links,
};

const direction = (ctx: Context) => ctx.random.pick(['inbound', 'outbound'] as const);

/** The pipeline of a deal: the same for pipelineId and stageId. */
function pipeline(ctx: Context) {
  return maybe(ctx.shared('pipeline'), ctx.refs.pipelines);
}

/** The stage of a deal: the same for stageId and lostReason. */
function stage(ctx: Context) {
  const stages = pipeline(ctx)?.stages.filter((each) => each.status === 'active') ?? [];
  return maybe(ctx.shared('stage'), stages);
}

const everyDueKind: readonly [DueKind, ...DueKind[]] = [DueKind.enum.date, DueKind.enum.instant];

/** A due of a kind the connection accepts. */
function due(ctx: Context): Due {
  const kind = ctx.random.pick(ctx.capabilities.dueKinds ?? everyDueKind);
  return kind === 'date' ? { kind, date: localDate(ctx) } : { kind, at: instant(ctx) };
}

const meetingStart = (ctx: Context) => instantMs(ctx, ctx.shared('meeting'));

const attendees = (ctx: Context): readonly MeetingAttendee[] => [
  { email: email(ctx), name: `${ctx.random.pick(firstNames)} ${ctx.random.pick(lastNames)}` },
];

const person = {
  firstName: (ctx: Context) => fit(personName(ctx, firstNames), lengthOf(ctx)),
  lastName: (ctx: Context) => tagged(ctx, personName(ctx, lastNames)),
  title: (ctx: Context) => fit(`${ctx.random.pick(adjectives)} manager`, lengthOf(ctx)),
  ownerId: user,
};

export const makers: MakerTable = {
  company: {
    name: (ctx) => tagged(ctx, companyName(ctx)),
    domain: (ctx) => `${ctx.random.pick(nouns)}${ctx.random.int(100)}.example.com`,
    website: url,
    industry: vocabulary,
    description: text,
    employeeCount: (ctx) => count(ctx, 5000),
    annualRevenue: (ctx) => ({ amount: decimal(ctx, 'number') }),
    parentCompanyId: recordOf('company'),
    ownerId: user,
    ...contactPoints,
  },
  contact: { ...person, companyId: recordOf('company'), birthday: localDate, ...contactPoints },
  lead: {
    ...person,
    // A CRM may make a company of this name, which only its tag lets a later run find and remove.
    companyName: (ctx) => tagged(ctx, companyName(ctx)),
    website: url,
    source: vocabulary,
    leadStatus: vocabulary,
    ...contactPoints,
  },
  deal: {
    name: (ctx) => tagged(ctx, `${ctx.random.pick(adjectives)} ${ctx.random.pick(nouns)}`),
    amount: (ctx) => ({ amount: decimal(ctx, 'number') }),
    probability: (ctx) => decimal(ctx, 'percent'),
    closeDate: localDate,
    // Only a lost deal has one.
    lostReason: (ctx) => (stage(ctx)?.outcome === 'lost' ? text(ctx) : undefined),
    companyId: recordOf('company'),
    ownerId: user,
    source: vocabulary,
    pipelineId: (ctx) => pipeline(ctx)?.id,
    stageId: (ctx) => stage(ctx)?.id,
    contactIds: (ctx) => {
      const id = recordOf('contact')(ctx);
      return id === undefined ? undefined : [id];
    },
  },
  task: {
    ...activity,
    due,
    done: flip,
    priority: (ctx) => ctx.random.pick(['low', 'normal', 'high'] as const),
    taskStatus: vocabulary,
  },
  call: {
    ...activity,
    at: instant,
    direction,
    // Whole minutes, as instants are: a CRM may keep a call's length in hours and minutes.
    // At most a day, also in the hard profile: no call is longer, and CRMs refuse absurd lengths.
    durationSeconds: (ctx) => 60 * Math.min(count(ctx, 60), 24 * 60),
    outcome: vocabulary,
    phone,
  },
  meeting: {
    ...activity,
    startAt: (ctx) => instantAt(meetingStart(ctx)),
    endAt: (ctx) => instantAt(meetingStart(ctx) + Math.max(meetingMs, unitMs(ctx))),
    allDay: () => false,
    location: street,
    attendees,
  },
  note: activity,
  email: { ...activity, at: instant, direction, from: email, to: (ctx) => [email(ctx)], cc: () => [] },
};
