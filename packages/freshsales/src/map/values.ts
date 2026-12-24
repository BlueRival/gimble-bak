// How field values become custom field values and back, written from these sections of
// https://developers.freshworks.com/crm/api/:
// #create_record_in_custom_module (a number, a lookup as an id, a dropdown, radio button and multiselect as the text of
// the choice)
// #contacts (a checkbox as true or false)
// How several choices are kept in one field is not stated. They are read from a list or a text with semicolons between
// them, and written as such a text, which is how subscription_types keeps several.
import {
  type CustomFieldChange,
  type CustomFieldValue,
  CustomFieldValue as Value,
  type FieldDefinition,
  type JsonValue,
} from '@gimble/server';
import { z } from 'zod';
import { numeric } from '../vendor/record.js';
import { dateOf, instantOf, timeSent } from './time.js';

const Json = z.json();
const textOf = (value: JsonValue) => (typeof value === 'string' ? value : undefined);
const scalarOf = (value: JsonValue) =>
  typeof value === 'number' || typeof value === 'string' ? String(value) : undefined;

/** The key of the option a value names, by its key or by its text. */
function optionOf(value: JsonValue, { options }: FieldDefinition): string | undefined {
  const given = scalarOf(value);
  const listed = options ?? [];
  return (listed.find(({ key }) => key === given) ?? listed.find(({ label }) => label === given))?.key;
}

/** The parts of a value that holds several choices. */
function partsOf(value: JsonValue): readonly JsonValue[] {
  if (typeof value !== 'object') return (textOf(value) ?? '').split(';').map((part) => part.trim());
  return Json.array().safeParse(value).data ?? [];
}

const optionsOf = (value: JsonValue, definition: FieldDefinition) =>
  partsOf(value)
    .map((each) => optionOf(each, definition))
    .filter((key) => key !== undefined);

function referenceOf(value: JsonValue, { referenceTo }: FieldDefinition) {
  const objectType = referenceTo?.[0];
  return { id: scalarOf(value), ...(objectType === undefined ? {} : { objectType }) };
}

/** The value in the shape of a custom field value, which the parse below checks. */
function candidate(definition: FieldDefinition, value: JsonValue) {
  const { type } = definition;
  switch (type) {
    case 'number':
    case 'user':
      return { type, value: scalarOf(value) };
    case 'date':
      return { type, value: dateOf(textOf(value)) };
    case 'datetime':
      return { type, value: instantOf(textOf(value)) };
    case 'enum':
      return { type, value: optionOf(value, definition) };
    case 'multi_enum':
      return { type, value: optionsOf(value, definition) };
    case 'reference':
      return { type, value: referenceOf(value, definition) };
    default:
      // A type with no value variant, such as unsupported, fails the parse below and is left out.
      return { type, value };
  }
}

/** The custom field value of a field, or undefined when it is empty or does not fit the field's type. */
export function readValue(definition: FieldDefinition, value: JsonValue | undefined): CustomFieldValue | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Value.safeParse(candidate(definition, value));
  return parsed.success ? parsed.data : undefined;
}

/** The number of a record, from its id, or undefined when it cannot be one of this CRM. */
export const idSent = (id: string) => (numeric.test(id) ? Number(id) : undefined);

type Written = Exclude<CustomFieldChange, { readonly type: 'clear' | 'money' }>;

function valueSent(change: Written): JsonValue | undefined {
  switch (change.type) {
    case 'number':
    case 'percent':
      return Number(change.value);
    case 'datetime':
      return timeSent(change.value);
    case 'multi_enum':
      return change.value.join(';');
    case 'reference':
      return idSent(change.value.id);
    case 'user':
      return idSent(change.value);
    default:
      return change.value;
  }
}

/** The value to store for a change: null empties the field, and undefined is a link to no record of this CRM. */
export function writeValue(change: CustomFieldChange): JsonValue | undefined {
  // No field of this CRM is of the type money, so core never lets one through.
  if (change.type === 'clear' || change.type === 'money') return null;
  const sent = valueSent(change);
  return sent === '' ? null : sent;
}
