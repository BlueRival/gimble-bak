import type { CustomFieldChange, FieldCapability, FieldDefinition, ObjectCapabilities } from '../index.js';
import { type JsonObject, type JsonValue, optionalFields } from '../connector.js';
import { customMakers } from './custom-values.js';
import { makers, type WritableType } from './makers.js';
import { randomOf } from './random.js';
import type { Context, Profile, Refs } from './values.js';

// Sample records for a live run: what the connection lists as writable, filled with values that fit its field
// definitions. One seed always gives the same values.

export interface GenerateInput {
  readonly objectType: WritableType;
  readonly capabilities: ObjectCapabilities;
  readonly fields: readonly FieldDefinition[];
  readonly seed: number;
  /** plain: typical values. hard: names with quotes and accents, limits, and every optional field emptied on update. */
  readonly profile?: Profile;
  /** Milliseconds since 1970: dates are chosen around it. */
  readonly now: number;
  readonly refs?: Refs;
  /** Put into the title field of the record, so the run can find what it made. */
  readonly tag: string;
}

export interface Generated {
  /** Input to create. */
  readonly create: JsonObject;
  /** Input to update the created record: the changes, and the optional fields to empty. */
  readonly update: { readonly changes: JsonObject; readonly clear: readonly string[] };
}

type Phase = Context['phase'];

type MakerOf = (ctx: Context) => JsonValue | undefined;

/** A field the record can carry, with what makes its value. */
interface Slot {
  readonly name: string;
  readonly make: MakerOf;
  readonly definition: FieldDefinition | undefined;
  readonly writable: (phase: Phase) => boolean;
  /** Whether an update may empty it. */
  readonly clearable: boolean;
}

const noRefs: Refs = { users: [], records: [], pipelines: [] };

function writableIn(capability: FieldCapability, phase: Phase): boolean {
  return capability.writable === 'always' || capability.writable === `${phase}_only`;
}

function unifiedSlots(input: GenerateInput): readonly Slot[] {
  const table: Readonly<Record<string, MakerOf | undefined>> = makers[input.objectType];
  const optional = optionalFields(input.objectType);
  return Object.entries(input.capabilities.fields).flatMap(([name, capability]): Slot[] => {
    const make = table[name];
    if (make === undefined) return [];
    const definition = input.fields.find((each) => !each.custom && each.unifiedField === name);
    const writable = (phase: Phase) => writableIn(capability, phase);
    return [{ name, make, definition, writable, clearable: capability.clearable && optional.includes(name) }];
  });
}

function customSlots(input: GenerateInput): readonly Slot[] {
  if (!input.capabilities.customFields) return [];
  const own = input.fields.filter((each) => each.objectType === input.objectType && each.custom && !each.readOnly);
  return own.map((definition) => ({
    name: definition.key,
    make: (ctx) => customMakers[definition.type](ctx, definition),
    definition,
    writable: () => true,
    clearable: !definition.required,
  }));
}

function contextOf(input: GenerateInput, phase: Phase) {
  const streams = (name: string) => randomOf(input.seed, `${input.objectType}/${name}`);
  return (slot: Slot): Context => ({
    random: streams(`${slot.name}/${phase}`),
    fixed: streams(slot.name),
    shared: (name) => streams(`@${name}/${phase}`),
    phase,
    profile: input.profile ?? 'plain',
    definition: slot.definition,
    capabilities: input.capabilities,
    now: input.now,
    refs: input.refs ?? noRefs,
    tag: input.tag,
  });
}

/** The values the slots get, leaving out each one that has nothing it may hold. */
function fill(slots: readonly Slot[], context: (slot: Slot) => Context): Readonly<Record<string, JsonValue>> {
  return Object.fromEntries(
    slots.flatMap((slot) => {
      const value = slot.make(context(slot));
      return value === undefined ? [] : [[slot.name, value]];
    }),
  );
}

function withCustom(unified: Readonly<Record<string, JsonValue>>, custom: Readonly<Record<string, JsonValue>>) {
  return Object.keys(custom).length === 0 ? unified : { ...unified, customFields: custom };
}

/** Fields that an update changes together: a stage belongs to a pipeline and may need a reason,
 * and a meeting ends after it starts. */
const together: readonly (readonly string[])[] = [
  ['pipelineId', 'stageId', 'lostReason'],
  ['startAt', 'endAt'],
];

/** The chosen slots, with the ones that must change together with them. */
function withPartners(chosen: readonly Slot[], slots: readonly Slot[]): readonly Slot[] {
  const names = chosen.map(({ name }) => name);
  const partners = together.filter((group) => group.some((name) => names.includes(name))).flat();
  return slots.filter(({ name }) => names.includes(name) || partners.includes(name));
}

const without = (slots: readonly Slot[], name: string) => slots.filter((slot) => slot.name !== name);
const has = (slots: readonly Slot[], name: string) => slots.some((slot) => slot.name === name);

/** The empty value of each field that the write schema requires and the connection cannot write. */
function requiredEmpty(input: GenerateInput, slots: readonly Slot[], context: (slot: Slot) => Context) {
  const optional = optionalFields(input.objectType);
  const required = slots.filter((slot) => !slot.writable('create') && !optional.includes(slot.name));
  return Object.fromEntries(
    Object.entries(fill(required, context)).flatMap(([name, value]): [string, JsonValue][] => {
      if (Array.isArray(value)) return [[name, []]];
      return typeof value === 'boolean' ? [[name, false]] : [];
    }),
  );
}

/** About half of the fields, and at least one when there is one, chosen by the seed. */
function some(input: GenerateInput, slots: readonly Slot[]): readonly Slot[] {
  const random = randomOf(input.seed, `${input.objectType}/@update`);
  const chosen = slots.filter(() => random.bool());
  const first = slots[random.int(slots.length)];
  return withPartners(chosen.length > 0 || first === undefined ? chosen : [first], slots);
}

interface UpdatePlan {
  readonly write: readonly Slot[];
  readonly clear: readonly Slot[];
}

/** plain: change some fields. hard: empty every field that may be emptied, and change the rest. */
function planUpdate(input: GenerateInput, slots: readonly Slot[], context: (slot: Slot) => Context): UpdatePlan {
  if (input.profile !== 'hard') {
    const filled = slots.filter((slot) => slot.make(context(slot)) !== undefined);
    return { write: some(input, filled), clear: [] };
  }
  return { write: slots.filter((slot) => !slot.clearable), clear: slots.filter((slot) => slot.clearable) };
}

/** The plan with the status of a task or whether it is done, not both: only the CRM knows which statuses are done. */
function oneStatus({ write, clear }: UpdatePlan): UpdatePlan {
  if (has(write, 'taskStatus')) return { write: without(write, 'done'), clear };
  return { write, clear: has(write, 'done') ? without(clear, 'taskStatus') : clear };
}

function update(input: GenerateInput, unified: readonly Slot[], custom: readonly Slot[]): Generated['update'] {
  const context = contextOf(input, 'update');
  const writable = (slot: Slot) => slot.writable('update');
  const fields = oneStatus(planUpdate(input, unified.filter(writable), context));
  const extra = planUpdate(input, custom.filter(writable), context);
  const cleared: Readonly<Record<string, CustomFieldChange>> = Object.fromEntries(
    extra.clear.map((slot) => [slot.name, { type: 'clear' }]),
  );
  const changes = withCustom(fill(fields.write, context), { ...fill(extra.write, context), ...cleared });
  return { changes, clear: fields.clear.map((slot) => slot.name) };
}

/** A record to create and an update to it, from what the connection says it supports. */
export function generate(input: GenerateInput): Generated {
  const unified = unifiedSlots(input);
  const custom = customSlots(input);
  const context = contextOf(input, 'create');
  const writable = (slot: Slot) => slot.writable('create');
  const written = unified.filter(writable);
  const fields = has(written, 'done') ? without(written, 'taskStatus') : written;
  const empty = requiredEmpty(input, unified, context);
  const create = withCustom({ ...empty, ...fill(fields, context) }, fill(custom.filter(writable), context));
  return { create, update: update(input, unified, custom) };
}
