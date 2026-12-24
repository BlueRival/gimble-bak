// How Salesforce field values become custom field values and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/field_types.htm (a
// multi-select picklist is one string with the values separated by semicolons; currency, percent and double are
// numbers; reference is an id)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/intro_valid_date_formats.htm (date and
// dateTime formats)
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
const decimalOf = (value: JsonValue) => (typeof value === 'number' ? String(value) : undefined);

function moneyOf(value: JsonValue, currency: CurrencyCode | undefined) {
  const amount = decimalOf(value);
  return amount === undefined ? undefined : { amount, ...(currency === undefined ? {} : { currency }) };
}

function listOf(value: JsonValue) {
  const parts = textOf(value)
    ?.split(';')
    .map((part) => part.trim());
  return parts?.filter((part) => part !== '');
}

function referenceOf(value: JsonValue, definition: FieldDefinition) {
  const id = textOf(value);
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
    case 'multi_enum':
      return { type, value: listOf(value) };
    case 'reference':
      return { type, value: referenceOf(value, definition) };
    default:
      // Text, a date, a boolean, an option key and a user id come as they are. A type with no value variant, such
      // as unsupported, fails the parse below and is left out.
      return { type, value };
  }
}

/**
 * The custom field value of a Salesforce value, or undefined when it is empty or does not fit the field's type.
 * `currency` is the currency of the record's amounts.
 */
export function readValue(
  definition: FieldDefinition,
  value: JsonValue | undefined,
  currency: CurrencyCode | undefined,
): CustomFieldValue | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Value.safeParse(candidate(definition, value, currency));
  return parsed.success ? parsed.data : undefined;
}

export type Written =
  { readonly ok: true; readonly value: JsonValue } | { readonly ok: false; readonly message: string };

const noSemicolon = 'This CRM separates the options of a multi-select with semicolons. Give keys without one.';

function listSent(keys: readonly string[]): Written {
  if (keys.some((key) => key.includes(';'))) return { ok: false, message: noSemicolon };
  return { ok: true, value: keys.length === 0 ? null : keys.join(';') };
}

/** The value Salesforce stores for a change. Null empties the field. */
export function writeValue(change: CustomFieldChange): Written {
  switch (change.type) {
    case 'clear':
      return { ok: true, value: null };
    case 'number':
    case 'percent':
      return { ok: true, value: Number(change.value) };
    case 'money':
      return { ok: true, value: Number(change.value.amount) };
    case 'multi_enum':
      return listSent(change.value);
    case 'reference':
      return { ok: true, value: change.value.id };
    default:
      // Text, a boolean, a date, a dateTime, an option key and a user id go as they are.
      return { ok: true, value: change.value === '' ? null : change.value };
  }
}
