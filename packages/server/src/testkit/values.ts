import {
  Decimal,
  type FieldDefinition,
  Instant,
  LocalDate,
  type ObjectCapabilities,
  type Pipeline,
  type RecordRef,
  type RemoteId,
} from '../index.js';
import type { Random } from './random.js';
import { adjectives, domains, firstNames, hardNames, lastNames, nouns, verbs } from './words.js';

// Values by kind, for unified fields and custom fields alike. Every value is fictional.

export type Profile = 'plain' | 'hard';

/** What a generated record may point at: users the connection lists and records the run created. */
export interface Refs {
  readonly users: readonly RemoteId[];
  readonly records: readonly RecordRef[];
  readonly pipelines: readonly Pick<Pipeline, 'id' | 'stages'>[];
}

/** What a value maker gets: its own random sequence, and what it needs to fit the field. */
export interface Context {
  /** For this field and this phase. */
  readonly random: Random;
  /** For this field, the same in both phases. */
  readonly fixed: Random;
  /** For this record and phase, the same for every field: for values that must agree, such as a stage and pipeline. */
  readonly shared: (name: string) => Random;
  readonly phase: 'create' | 'update';
  readonly profile: Profile;
  /** The definition of the field, when the connection gives one. */
  readonly definition: FieldDefinition | undefined;
  /** What the connection supports for the record type. */
  readonly capabilities: ObjectCapabilities;
  readonly now: number;
  readonly refs: Refs;
  readonly tag: string;
}

const defaultLength = 255;
const defaultDecimals = 2;
const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const yearMinutes = 365 * 24 * 60;

/** A random entry of a list, or undefined when it is empty. */
export function maybe<T>(random: Random, list: readonly T[]): T | undefined {
  return list[random.int(list.length)];
}

export function lengthOf({ definition }: Context): number {
  return definition?.maxLength ?? defaultLength;
}

/** At most `max` characters, counted in code points, with no space at the end. */
export function fit(text: string, max: number): string {
  // A string never has more code points than UTF-16 units, so a short one needs no splitting.
  if (text.length <= max) return text.trimEnd();
  return Array.from(text).slice(0, max).join('').trimEnd();
}

export function personName(ctx: Context, list: typeof firstNames | typeof lastNames): string {
  return ctx.profile === 'hard' && ctx.random.bool() ? ctx.random.pick(hardNames) : ctx.random.pick(list);
}

export function sentence({ random, profile }: Context): string {
  const words = `${random.pick(verbs)} the ${random.pick(adjectives)} ${random.pick(nouns)}`;
  const extra = profile === 'hard' ? ` for ${random.pick(hardNames)}` : '';
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${extra}.`;
}

/** Exactly `max` characters, ending in a letter. */
function fill(ctx: Context, max: number): string {
  const first = sentence(ctx);
  const parts = [first];
  let length = Array.from(first).length;
  while (length < max) {
    const next = sentence(ctx);
    parts.push(next);
    length += 1 + Array.from(next).length;
  }
  return `${Array.from(parts.join(' '))
    .slice(0, max - 1)
    .join('')}x`;
}

/** Text of one of three lengths: a few words, a sentence, or the most the field holds. */
export function text(ctx: Context): string {
  const max = lengthOf(ctx);
  const kind = ctx.random.int(3);
  if (kind === 0) return fit(`${ctx.random.pick(adjectives)} ${ctx.random.pick(nouns)}`, max);
  if (kind === 1) return fit(sentence(ctx), max);
  return fill(ctx, max);
}

/** The text a maker chose, with the run tag at its end so the run can find and remove the record. */
export function tagged(ctx: Context, chosen: string): string {
  const room = lengthOf(ctx) - Array.from(ctx.tag).length - 1;
  return room > 0 ? `${fit(chosen, room)} ${ctx.tag}` : fit(ctx.tag, lengthOf(ctx));
}

/** An address with the time of the run in it: a CRM may refuse one that a contact of an earlier run still has. */
export function email(ctx: Context): string {
  const local = `${ctx.random.pick(firstNames)}.${ctx.random.pick(lastNames)}.${ctx.now.toString(36)}`;
  return fit(`${local.toLowerCase()}@${ctx.random.pick(domains)}`, lengthOf(ctx));
}

/** A number in the range kept for fiction, 555-0100 to 555-0199. */
export function phone({ random }: Context): string {
  return `+1 201-555-01${String(random.int(100)).padStart(2, '0')}`;
}

export function url(ctx: Context): string {
  return fit(`https://${ctx.random.pick(nouns)}${ctx.random.int(100)}.example.com/`, lengthOf(ctx));
}

/** Both ways: a boolean has one value on create and the other on update. */
export function flip({ fixed, phase }: Context): boolean {
  return fixed.bool() !== (phase === 'update');
}

const scales = {
  number: { below: 100_000, highest: 999_999_999, lowest: -999_999_999, capped: false },
  percent: { below: 100, highest: 100, lowest: 0, capped: true },
} as const;

function digits(random: Random, count: number): string {
  return Array.from({ length: count }, () => String(random.int(10))).join('');
}

/** The largest, the smallest and the smallest above zero that the decimals allow. */
function extremes(scale: (typeof scales)[keyof typeof scales], places: number): readonly [string, ...string[]] {
  const nines = places > 0 && !scale.capped ? `.${'9'.repeat(places)}` : '';
  const tiny = places > 0 ? `0.${'1'.padStart(places, '0')}` : '1';
  const lowest = scale.lowest < 0 ? `${scale.lowest}${nines}` : '0';
  return [`${scale.highest}${nines}`, lowest, tiny];
}

export function decimal(ctx: Context, kind: keyof typeof scales): Decimal {
  const places = ctx.definition?.decimals ?? defaultDecimals;
  if (ctx.profile === 'hard') return Decimal.parse(ctx.random.pick(extremes(scales[kind], places)));
  const whole = ctx.random.int(scales[kind].below);
  const fraction = digits(ctx.random, ctx.random.int(places + 1));
  return Decimal.parse(fraction === '' ? String(whole) : `${whole}.${fraction}`);
}

/** A whole number: a typical one, or in the hard profile zero or a large one. */
export function count(ctx: Context, below: number): number {
  if (ctx.profile === 'hard') return ctx.random.pick([0, 999_999_999]);
  return 1 + ctx.random.int(below);
}

/** The length of the unit the connection keeps the moments of this object to. */
export function unitMs({ capabilities }: Context): number {
  return capabilities.timePrecision === 'day' ? dayMs : minuteMs;
}

/** A moment on a whole unit the connection keeps, within a year either side of the run. */
export function instantMs(ctx: Context, random: Random): number {
  const ms = (Math.floor(ctx.now / minuteMs) + random.int(2 * yearMinutes) - yearMinutes) * minuteMs;
  return ms - (ms % unitMs(ctx));
}

export function instantAt(ms: number): Instant {
  return Instant.parse(new Date(ms).toISOString().replace('.000Z', 'Z'));
}

export function instant(ctx: Context): Instant {
  return instantAt(instantMs(ctx, ctx.random));
}

export function localDate(ctx: Context): LocalDate {
  return LocalDate.parse(new Date(instantMs(ctx, ctx.random)).toISOString().slice(0, 10));
}

/** The keys of the active options of a field. */
export function activeKeys(definition: FieldDefinition): readonly string[] {
  return (definition.options ?? []).filter((option) => option.active).map((option) => option.key);
}

/** One to all of the active options, in their order. */
export function someKeys(ctx: Context, definition: FieldDefinition): readonly string[] | undefined {
  const keys = activeKeys(definition);
  const chosen = keys.filter(() => ctx.random.bool());
  return keys.length === 0 ? undefined : chosen.length > 0 ? chosen : keys.slice(0, 1);
}

export function user(ctx: Context): RemoteId | undefined {
  return maybe(ctx.random, ctx.refs.users);
}

/** A record of the run of one of the types, or of any type when none are named. */
export function reference(ctx: Context, types: readonly RecordRef['objectType'][] | undefined): RecordRef | undefined {
  const records = ctx.refs.records.filter((record) => types === undefined || types.includes(record.objectType));
  return maybe(ctx.random, records);
}
