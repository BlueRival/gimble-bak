// What the mappings of every Salesforce object share, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_retrieve.htm (a record holds
// its fields by API name, standard and custom alike)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_currencytype.htm (CurrencyIsoCode: the currency of a record's amounts in an org with more
// than one currency)
import type { CurrencyCode, CustomFields, CustomFieldWrite, FieldDefinition, JsonObject, JsonValue } from 'gimble';
import { CurrencyCode as Currency } from 'gimble';
import { fail, type Outcome, type TenantSettings } from 'gimble/connector';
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

/** True when an amount can be written: it names no currency, or that of the org. */
export const writableAmount = (currency: string | undefined, { defaultCurrency }: TenantSettings) =>
  currency === undefined || currency === defaultCurrency;

export function customSent(customFields: CustomFieldWrite | undefined, { definitions, settings }: View): Part {
  const sent: [string, JsonValue][] = [];
  for (const [key, change] of Object.entries(customFields ?? {})) {
    const path = `customFields.${key}`;
    if (!definitions.some((definition) => definition.key === key)) {
      return invalid(path, 'This CRM account has no field with this key. Read the field definitions for the keys.');
    }
    if (change.type === 'money' && !writableAmount(change.value.currency, settings)) return invalid(path, sameCurrency);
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
