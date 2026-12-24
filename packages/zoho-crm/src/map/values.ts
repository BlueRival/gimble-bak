// How Zoho CRM field values become custom field values and back, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (the value of each field type: numbers for
// amounts, a list for a multi-select, an object with an id for a lookup)
import {
  type CurrencyCode,
  type CustomFieldChange,
  type CustomFieldValue,
  CustomFieldValue as Value,
  type FieldDefinition,
  type JsonValue,
} from '@gimble/server';
import { z } from 'zod';
import { instantOf, zohoTime } from './time.js';

const Linked = z.looseObject({ id: z.string().min(1) });

/** The id of the record or user a lookup names. */
export const linkedId = (value: JsonValue | undefined) => Linked.safeParse(value).data?.id;

const textOf = (value: JsonValue) => (typeof value === 'string' ? value : undefined);

/** A bigint comes as text, other numbers as numbers. */
const decimalOf = (value: JsonValue) =>
  typeof value === 'number' || typeof value === 'string' ? String(value) : undefined;

function moneyOf(value: JsonValue, currency: CurrencyCode | undefined) {
  const amount = decimalOf(value);
  return amount === undefined ? undefined : { amount, ...(currency === undefined ? {} : { currency }) };
}

function referenceOf(value: JsonValue, definition: FieldDefinition) {
  const id = linkedId(value);
  const objectType = definition.referenceTo?.[0];
  return id === undefined ? undefined : { id, ...(objectType === undefined ? {} : { objectType }) };
}

/** The value in the shape of a custom field value, which the parse below checks. */
function candidate(definition: FieldDefinition, value: JsonValue, currency: CurrencyCode | undefined) {
  const { type } = definition;
  switch (type) {
    case 'number':
    case 'percent':
      return { type, value: decimalOf(value) };
    case 'money':
      return { type, value: moneyOf(value, currency) };
    case 'datetime':
      return { type, value: instantOf(textOf(value)) };
    case 'reference':
      return { type, value: referenceOf(value, definition) };
    case 'user':
      return { type, value: linkedId(value) };
    default:
      // A type with no value variant, such as unsupported, fails the parse below and is left out.
      return { type, value };
  }
}

const isEmpty = (value: JsonValue | undefined) =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

/** The custom field value of a Zoho value, or undefined when it is empty or does not fit the field's type. */
export function readValue(
  definition: FieldDefinition,
  value: JsonValue | undefined,
  currency: CurrencyCode | undefined,
): CustomFieldValue | undefined {
  if (value === undefined || isEmpty(value)) return undefined;
  const parsed = Value.safeParse(candidate(definition, value, currency));
  return parsed.success ? parsed.data : undefined;
}

/** The changes whose value is a number for Zoho, or an object with an id. */
type OtherChange = Exclude<CustomFieldChange, { readonly type: 'number' | 'percent' | 'money' | 'clear' }>;

/** The value Zoho stores for a change. Null empties the field. */
export function writeValue(change: CustomFieldChange): JsonValue {
  switch (change.type) {
    case 'clear':
      return null;
    case 'number':
    case 'percent':
      return Number(change.value);
    case 'money':
      return Number(change.value.amount);
    default:
      return otherSent(change);
  }
}

function otherSent(change: OtherChange): JsonValue {
  switch (change.type) {
    case 'datetime':
      return zohoTime(change.value);
    case 'multi_enum':
      return change.value.length === 0 ? null : change.value;
    case 'reference':
      return { id: change.value.id };
    case 'user':
      return { id: change.value };
    default:
      return change.value === '' ? null : change.value;
  }
}
