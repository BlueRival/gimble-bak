// What the mappings of every Salesforce object share, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_retrieve.htm (a record holds
// its fields by API name, standard and custom alike)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_currencytype.htm (CurrencyIsoCode: the currency of a record's amounts in an org with more
// than one currency)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/field_types.htm (Currency
// Field Type: CurrencyIsoCode exists only in an org with several currencies; setting it converts the record's amounts,
// and amounts sent in the same call are taken in the new currency without conversion; a code the org does not have is
// refused)
import type {
  CurrencyCode,
  CustomFields,
  CustomFieldWrite,
  FieldDefinition,
  JsonObject,
  JsonValue,
} from '@gimble/server';
import { CurrencyCode as Currency } from '@gimble/server';
import { fail, type Outcome, type TenantSettings } from '@gimble/server/connector';
import type { SObject } from '../vendor/sobject.js';
import type { UnifiedFields } from './fields.js';
import { readValue, writeValue } from './values.js';

/** The field definitions and settings of the tenant that the mapping needs. */
export interface View {
  readonly definitions: readonly FieldDefinition[];
  readonly settings: TenantSettings;
}

/** One part of the body of a write, or the reason it cannot be sent. */
export type Part = Outcome<JsonObject>;

export const entry = <T>(key: string, value: T | undefined) => (value === undefined ? {} : { [key]: value });

export const invalid = (path: string, message: string) =>
  fail('validation_failed', message, { issues: [{ path, message }] });

/** The value of a field of a record, or nothing when the record does not hold it. */
const valueAt = (record: SObject, key: string): JsonValue | undefined =>
  Object.entries(record).find(([name]) => name === key)?.[1];

/** The text of a field, or nothing for an empty one. */
export function text(record: SObject, key: string): string | undefined {
  const value = valueAt(record, key);
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

export function numberAt(record: SObject, key: string): number | undefined {
  const value = valueAt(record, key);
  return typeof value === 'number' ? value : undefined;
}

/** The currency of the amounts of a record: its own in an org with more than one, else that of the org. */
export function currencyOf(record: SObject, settings: TenantSettings): CurrencyCode | undefined {
  const own = Currency.safeParse(text(record, 'CurrencyIsoCode'));
  return own.success ? own.data : settings.defaultCurrency;
}

/** The values of the fields of a record that back no unified field: its custom fields and the other standard ones. */
export function readCustom(record: SObject, { definitions, settings }: View): CustomFields {
  const currency = currencyOf(record, settings);
  const values = definitions
    .filter(({ unifiedField }) => unifiedField === undefined)
    .flatMap((definition) => {
      const value = readValue(definition, valueAt(record, definition.key), currency);
      return value === undefined ? [] : [[definition.key, value] as const];
    });
  return Object.fromEntries(values);
}

/** The parts of a write joined, or the first that failed. */
export function joinParts(parts: readonly Part[]): Part {
  let body: JsonObject = {};
  for (const part of parts) {
    if (!part.ok) return part;
    body = { ...body, ...part.value };
  }
  return { ok: true, value: body };
}

export const sameCurrency =
  'Gimble writes amounts in the currency of the CRM account only. Give the amount without a currency, or in that one.';

/** An amount of a write: where it is in the write, and the currency it names. */
export type AmountAt = readonly [path: string, currency: string | undefined];

const currencyKey = 'CurrencyIsoCode';

const oneCurrency =
  'A record keeps all its amounts in one currency. Give every amount of the write in the same currency.';

/** The currencies a write names, with where: in its amounts, and in a value written to CurrencyIsoCode itself. */
function currenciesOf(
  unified: readonly AmountAt[],
  customFields: CustomFieldWrite | undefined,
): readonly (readonly [string, string])[] {
  const custom = Object.entries(customFields ?? {}).map(([key, change]): AmountAt => {
    const path = `customFields.${key}`;
    if (change.type === 'money') return [path, change.value.currency];
    return [path, key === currencyKey && change.type === 'enum' ? change.value : undefined];
  });
  return [...unified, ...custom].flatMap(([path, currency]) => (currency === undefined ? [] : [[path, currency]]));
}

/**
 * The currency of the record to send with its amounts. In an org with several currencies the record takes the one the
 * amounts name, so that they are kept as given. In an org with one, only that currency can be named.
 */
export function currencySent(
  { definitions, settings }: View,
  unified: readonly AmountAt[],
  customFields: CustomFieldWrite | undefined,
): Part {
  const named = currenciesOf(unified, customFields);
  const first = named[0];
  if (first === undefined) return { ok: true, value: {} };
  const [path, currency] = first;
  const other = named.find(([, code]) => code !== currency);
  if (other !== undefined) return invalid(other[0], oneCurrency);
  if (definitions.some(({ key }) => key === currencyKey)) return { ok: true, value: { [currencyKey]: currency } };
  return currency === settings.defaultCurrency ? { ok: true, value: {} } : invalid(path, sameCurrency);
}

export function customSent(customFields: CustomFieldWrite | undefined, { definitions }: View): Part {
  const sent: [string, JsonValue][] = [];
  for (const [key, change] of Object.entries(customFields ?? {})) {
    const path = `customFields.${key}`;
    if (!definitions.some((definition) => definition.key === key)) {
      return invalid(path, 'This CRM account has no field with this key. Read the field definitions for the keys.');
    }
    const written = writeValue(change);
    if (!written.ok) return invalid(path, written.message);
    sent.push([key, written.value]);
  }
  return { ok: true, value: Object.fromEntries(sent) };
}

/**
 * The fields the org has of a unified field's part of a write. A field that holds a value but that the org does not
 * have is refused; one that only empties is left out, as there is nothing to empty.
 */
export function keptPart(path: string, value: JsonObject, { definitions }: View): Part {
  const has = new Set<string>(definitions.map(({ key }) => key));
  const missing = Object.entries(value).filter(([key, held]) => !has.has(key) && held !== null);
  if (missing.length > 0) {
    const names = missing.map(([key]) => key).join(', ');
    return invalid(path, `This CRM account has no field ${names}, so it cannot keep this value.`);
  }
  return { ok: true, value: Object.fromEntries(Object.entries(value).filter(([key]) => has.has(key))) };
}

/** The fields the org has behind the unified fields named in `clear`, each emptied. */
export function clearedSent(unified: UnifiedFields, clear: readonly string[], { definitions }: View): JsonObject {
  const has = new Set<string>(definitions.map(({ key }) => key));
  const backing = Object.entries(unified).filter(([key, field]) => clear.includes(field) && has.has(key));
  return Object.fromEntries(backing.map(([key]) => [key, null]));
}
