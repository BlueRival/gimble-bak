// How HubSpot property values (always strings) become custom field values and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide
import {
  type CurrencyCode,
  type CustomFieldChange,
  type CustomFieldValue,
  CustomFieldValue as Value,
  type FieldDefinition,
} from '@gimble/server';

/** The value of a property as a custom field value, or undefined when it is empty or does not parse. */
function candidate(type: FieldDefinition['type'], text: string, currency: CurrencyCode | undefined) {
  switch (type) {
    case 'money':
      return { type, value: { amount: text, ...(currency === undefined ? {} : { currency }) } };
    case 'multi_enum':
      return { type, value: text.split(';').filter((key) => key !== '') };
    case 'reference':
      return { type, value: { id: text } };
    default:
      // A type with no value variant, such as unsupported, fails the parse below and is left out.
      return { type, value: text };
  }
}

const booleans: Readonly<Record<string, boolean>> = { true: true, false: false };

export function readValue(
  definition: FieldDefinition,
  text: string | null | undefined,
  currency: CurrencyCode | undefined,
): CustomFieldValue | undefined {
  if (text === null || text === undefined || text === '') return undefined;
  if (definition.type === 'boolean') {
    const value = booleans[text];
    return value === undefined ? undefined : { type: 'boolean', value };
  }
  const parsed = Value.safeParse(candidate(definition.type, text, currency));
  return parsed.success ? parsed.data : undefined;
}

export type Written = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string };

const sameCurrency = 'This CRM keeps amounts in the currency of the account. Give the amount in that currency.';

/** The text HubSpot stores for a change. An empty string empties the property. */
export function writeValue(change: CustomFieldChange, currency: CurrencyCode | undefined): Written {
  switch (change.type) {
    case 'clear':
      return { ok: true, text: '' };
    case 'money':
      return change.value.currency === undefined || change.value.currency === currency
        ? { ok: true, text: change.value.amount }
        : { ok: false, message: sameCurrency };
    case 'boolean':
      return { ok: true, text: String(change.value) };
    case 'multi_enum':
      return { ok: true, text: change.value.join(';') };
    case 'reference':
      return { ok: true, text: change.value.id };
    default:
      return { ok: true, text: change.value };
  }
}
