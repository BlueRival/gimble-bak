// How Dataverse column values become custom field values and back, written from:
// multi-select-picklist (several choices are one text, the numbers with commas between them)
// webapi/query/select-columns (a choice is its number, an amount is a number)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import {
  type CurrencyCode,
  type CustomFieldChange,
  type CustomFieldValue,
  CustomFieldValue as Value,
  type FieldDefinition,
  type JsonValue,
} from '@gimble/server';
import { instantOf } from './time.js';

const textOf = (value: JsonValue) => (typeof value === 'string' ? value : undefined);
/** A big integer may come as text, other numbers as numbers. */
const digitsOf = (value: JsonValue) =>
  typeof value === 'number' || typeof value === 'string' ? String(value) : undefined;

function moneyOf(value: JsonValue, currency: CurrencyCode | undefined) {
  const amount = digitsOf(value);
  return amount === undefined ? undefined : { amount, ...(currency === undefined ? {} : { currency }) };
}

const listOf = (value: JsonValue) =>
  textOf(value)
    ?.split(',')
    .map((part) => part.trim());

function referenceOf(value: JsonValue, { referenceTo }: FieldDefinition) {
  const objectType = referenceTo?.[0];
  return { id: value, ...(objectType === undefined ? {} : { objectType }) };
}

/** The value in the shape of a custom field value, which the parse below checks. */
function candidate(definition: FieldDefinition, value: JsonValue, currency: CurrencyCode | undefined) {
  const { type } = definition;
  switch (type) {
    case 'number':
    case 'enum':
      return { type, value: digitsOf(value) };
    case 'money':
      return { type, value: moneyOf(value, currency) };
    case 'datetime':
      return { type, value: instantOf(textOf(value)) };
    case 'multi_enum':
      return { type, value: listOf(value) };
    case 'reference':
      return { type, value: referenceOf(value, definition) };
    default:
      // A type with no value variant, such as unsupported, fails the parse below and is left out.
      return { type, value };
  }
}

/** The custom field value of a column, or undefined when it is empty or does not fit the field's type. */
export function readValue(
  definition: FieldDefinition,
  value: JsonValue | undefined,
  currency: CurrencyCode | undefined,
): CustomFieldValue | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Value.safeParse(candidate(definition, value, currency));
  return parsed.success ? parsed.data : undefined;
}

/** The changes a column takes as a value. A link to a record is set through its relationship (links.ts). */
export type PlainChange = Exclude<CustomFieldChange, { readonly type: 'reference' | 'user' }>;

/** The value to store for a change. Null empties the column. */
export function writeValue(change: PlainChange): JsonValue {
  switch (change.type) {
    case 'clear':
      return null;
    case 'number':
    case 'percent':
    case 'enum':
      return Number(change.value);
    case 'money':
      return Number(change.value.amount);
    default:
      return otherSent(change);
  }
}

/** The changes whose value is a text or a boolean. An empty one empties the column. */
function otherSent({
  value,
}: Exclude<PlainChange, { readonly type: 'clear' | 'number' | 'percent' | 'enum' | 'money' }>) {
  const sent = typeof value === 'object' ? value.join(',') : value;
  return sent === '' ? null : sent;
}
