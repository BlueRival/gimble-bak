import { z } from 'zod';
import { ObjectType } from './operations.js';
import { Decimal, FieldKey, Instant, LocalDate, Money, RemoteId } from './primitives.js';

export const FieldType = z.enum([
  'text',
  'textarea',
  'number',
  'percent',
  'money',
  'boolean',
  'date',
  'datetime',
  'enum',
  'multi_enum',
  'email',
  'phone',
  'url',
  'reference',
  'user',
  'unsupported',
]);
export type FieldType = z.infer<typeof FieldType>;

const lengthTypes: ReadonlySet<FieldType> = new Set(['text', 'textarea', 'email', 'phone', 'url']);
const decimalTypes: ReadonlySet<FieldType> = new Set(['number', 'percent', 'money']);

export const FieldOption = z
  .strictObject({
    /** The stored value. */
    key: z.string(),
    label: z.string(),
    active: z.boolean(),
    order: z.number().int().nonnegative().exactOptional(),
  })
  .readonly();
export type FieldOption = z.infer<typeof FieldOption>;

export const FieldDefinition = z
  .strictObject({
    objectType: ObjectType,
    key: FieldKey,
    label: z.string(),
    type: FieldType,
    /** True for a field the tenant added. */
    custom: z.boolean(),
    /** The name of the unified field this field backs, such as "closeDate". */
    unifiedField: z.string().exactOptional(),
    required: z.boolean(),
    readOnly: z.boolean(),
    /** Types `enum` and `multi_enum` only. */
    options: z.array(FieldOption).readonly().exactOptional(),
    /** Type `reference` only, when it points at unified objects. */
    referenceTo: z.array(ObjectType).readonly().exactOptional(),
    description: z.string().exactOptional(),
    /** Types `text`, `textarea`, `email`, `phone` and `url` only: the most characters a value may have. */
    maxLength: z.number().int().positive().exactOptional(),
    /** Types `number`, `percent` and `money` only: the most digits a value may have after the decimal point. */
    decimals: z.number().int().nonnegative().exactOptional(),
  })
  .refine((field) => field.maxLength === undefined || lengthTypes.has(field.type), {
    path: ['maxLength'],
    error: 'Only a field that holds text has a length.',
  })
  .refine((field) => field.decimals === undefined || decimalTypes.has(field.type), {
    path: ['decimals'],
    error: 'Only a field that holds a number has decimals.',
  })
  .readonly();
export type FieldDefinition = z.infer<typeof FieldDefinition>;

const Reference = z.strictObject({ objectType: ObjectType.exactOptional(), id: RemoteId }).readonly();

const customFieldValueOptions = [
  z.strictObject({ type: z.literal('text'), value: z.string() }).readonly(),
  z.strictObject({ type: z.literal('textarea'), value: z.string() }).readonly(),
  z.strictObject({ type: z.literal('number'), value: Decimal }).readonly(),
  z.strictObject({ type: z.literal('percent'), value: Decimal }).readonly(),
  z.strictObject({ type: z.literal('money'), value: Money }).readonly(),
  z.strictObject({ type: z.literal('boolean'), value: z.boolean() }).readonly(),
  z.strictObject({ type: z.literal('date'), value: LocalDate }).readonly(),
  z.strictObject({ type: z.literal('datetime'), value: Instant }).readonly(),
  z.strictObject({ type: z.literal('enum'), value: z.string() }).readonly(),
  z.strictObject({ type: z.literal('multi_enum'), value: z.array(z.string()).readonly() }).readonly(),
  z.strictObject({ type: z.literal('email'), value: z.string() }).readonly(),
  z.strictObject({ type: z.literal('phone'), value: z.string() }).readonly(),
  z.strictObject({ type: z.literal('url'), value: z.string() }).readonly(),
  z.strictObject({ type: z.literal('reference'), value: Reference }).readonly(),
  z.strictObject({ type: z.literal('user'), value: RemoteId }).readonly(),
] as const;

/**
 * The value of a custom field. Its `type` equals the type in the field definition. A percent of "12.5" means 12.5
 * percent. The value of an `enum` is the key of an option.
 */
export const CustomFieldValue = z.discriminatedUnion('type', customFieldValueOptions);
export type CustomFieldValue = z.infer<typeof CustomFieldValue>;

/** The custom fields of a record, by field key. A field with no value is absent. */
export const CustomFields = z.record(FieldKey, CustomFieldValue).readonly();
export type CustomFields = z.infer<typeof CustomFields>;

/** One change to a custom field: its new value, or `{ type: 'clear' }` to empty it. */
export const CustomFieldChange = z.discriminatedUnion('type', [
  ...customFieldValueOptions,
  z.strictObject({ type: z.literal('clear') }).readonly(),
]);
export type CustomFieldChange = z.infer<typeof CustomFieldChange>;

/** Custom fields to write, by field key. Only the named fields change. */
export const CustomFieldWrite = z.record(FieldKey, CustomFieldChange).readonly();
export type CustomFieldWrite = z.infer<typeof CustomFieldWrite>;
