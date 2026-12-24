// How Pipedrive field values become custom field values and back, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml
// (POST /activities: the format of custom_fields per field type)
import {
  type CurrencyCode,
  type CustomFieldChange,
  type CustomFieldValue,
  CustomFieldValue as Value,
  type FieldDefinition,
  type JsonValue,
} from '@gimble/server';
import type { FieldValue } from '../vendor/value.js';

const idOf = (value: FieldValue) =>
  typeof value === 'number' || typeof value === 'string' ? String(value) : undefined;

function moneyOf(value: FieldValue, currency: CurrencyCode | undefined) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || typeof value['value'] !== 'number') {
    return undefined;
  }
  const given = value['currency'];
  const code = typeof given === 'string' ? given : currency;
  return { amount: String(value['value']), ...(code === undefined ? {} : { currency: code }) };
}

const decimalOf = (value: FieldValue) => (typeof value === 'number' ? String(value) : undefined);
const listOf = (value: FieldValue) => (Array.isArray(value) ? value.map(String) : undefined);

function referenceOf(value: FieldValue, definition: FieldDefinition) {
  const id = idOf(value);
  const objectType = definition.referenceTo?.[0];
  return id === undefined ? undefined : { id, ...(objectType === undefined ? {} : { objectType }) };
}

/** The value in the shape of a custom field value, which the parse below checks. */
function candidate(definition: FieldDefinition, value: FieldValue, currency: CurrencyCode | undefined) {
  const { type } = definition;
  switch (type) {
    case 'number':
    case 'percent':
      return { type, value: decimalOf(value) };
    case 'money':
      return { type, value: moneyOf(value, currency) };
    case 'enum':
    case 'user':
      return { type, value: idOf(value) };
    case 'multi_enum':
      return { type, value: listOf(value) };
    case 'reference':
      return { type, value: referenceOf(value, definition) };
    default:
      // A type with no value variant, such as unsupported, fails the parse below and is left out.
      return { type, value };
  }
}

/** The custom field value of a Pipedrive value, or undefined when it is empty or does not fit the field's type. */
export function readValue(
  definition: FieldDefinition,
  value: FieldValue | undefined,
  currency: CurrencyCode | undefined,
): CustomFieldValue | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Value.safeParse(candidate(definition, value, currency));
  return parsed.success ? parsed.data : undefined;
}

export type Written =
  { readonly ok: true; readonly value: JsonValue } | { readonly ok: false; readonly message: string };

const integer = /^\d+$/;
const notAnId = 'This CRM keeps option keys and record ids as whole numbers. Give the key or id as this CRM lists it.';
const noType = 'This CRM has no field of this type. Give a value of the type the field definition names.';

function idsSent(keys: readonly string[]): Written {
  if (keys.some((key) => integer.exec(key) === null)) return { ok: false, message: notAnId };
  return { ok: true, value: keys.map(Number) };
}

/** The integer Pipedrive stores for an option key or a record id. */
export const idSent = (key: string): Written =>
  integer.exec(key) === null ? { ok: false, message: notAnId } : { ok: true, value: Number(key) };

/** The value and currency Pipedrive stores for an amount. */
export const moneySent = ({ amount, currency }: { readonly amount: string; readonly currency?: string }) => ({
  value: Number(amount),
  ...(currency === undefined ? {} : { currency }),
});

/** The changes whose value is one string: a number, an option key, a user id or text. */
type ScalarChange = Exclude<
  CustomFieldChange,
  { readonly type: 'clear' | 'money' | 'multi_enum' | 'reference' | 'boolean' | 'datetime' }
>;

function scalarSent(change: ScalarChange): Written {
  switch (change.type) {
    case 'number':
    case 'percent':
      return { ok: true, value: Number(change.value) };
    case 'enum':
    case 'user':
      return idSent(change.value);
    default:
      return { ok: true, value: change.value === '' ? null : change.value };
  }
}

/** The value Pipedrive stores for a change. Null empties the field. */
export function writeValue(change: CustomFieldChange): Written {
  switch (change.type) {
    case 'clear':
      return { ok: true, value: null };
    case 'money':
      return { ok: true, value: moneySent(change.value) };
    case 'multi_enum':
      return change.value.length === 0 ? { ok: true, value: null } : idsSent(change.value);
    case 'reference':
      return idSent(change.value.id);
    case 'boolean':
    case 'datetime':
      return { ok: false, message: noType };
    default:
      return scalarSent(change);
  }
}
