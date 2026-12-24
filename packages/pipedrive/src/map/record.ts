// What the mappings of every Pipedrive object share, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizations/{id}: standard fields at the top,
// custom fields in custom_fields by field code)
import {
  Address,
  type CustomFields,
  RemoteId,
  type CustomFieldWrite,
  Decimal,
  type FieldDefinition,
  type JsonObject,
} from '@gimble/server';
import { fail, type Outcome, type TenantSettings } from '@gimble/server/connector';
import { FieldValue, FieldValues, type PostalAddress } from '../vendor/value.js';
import type { UnifiedFields } from './fields.js';
import { idSent, readValue, writeValue } from './values.js';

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

/** The value of one field of a record, in a shape the value mapping takes. */
function valueOf<Value>(
  record: Readonly<Record<string, Value>>,
  customs: Readonly<Record<string, FieldValue>>,
  { key, custom }: FieldDefinition,
): FieldValue | undefined {
  const found = custom ? customs[key] : Object.entries(record).find(([name]) => name === key)?.[1];
  const parsed = FieldValue.safeParse(found);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The values of the fields of a record that back no unified field: its custom fields, which Pipedrive returns under
 * `custom_fields`, and the other standard ones, which it returns at the top.
 */
export function readCustom<Value>(
  record: Readonly<Record<string, Value>>,
  { definitions, settings }: View,
): CustomFields {
  const parsed = FieldValues.safeParse(record['custom_fields'] ?? {});
  const customs = parsed.success ? parsed.data : {};
  const values = definitions
    .filter(({ unifiedField }) => unifiedField === undefined)
    .flatMap((definition) => {
      const value = readValue(definition, valueOf(record, customs, definition), settings.defaultCurrency);
      return value === undefined ? [] : [[definition.key, value] as const];
    });
  return Object.fromEntries(values);
}

/** The parts of a write joined, or the first that failed. `base` comes first, so a part can replace what it holds. */
export function joinParts(base: JsonObject, parts: readonly Part[]): Outcome<JsonObject> {
  let body = base;
  for (const part of parts) {
    if (!part.ok) return part;
    body = { ...body, ...part.value };
  }
  return { ok: true, value: body };
}

/** The text, or nothing for an empty one. */
export const filled = (value: string | null | undefined) =>
  value === null || value === undefined || value.trim() === '' ? undefined : value;

/** A number as a decimal, or nothing when there is none. */
export const decimalOf = (value: number | null | undefined) =>
  value === null || value === undefined ? undefined : Decimal.safeParse(String(value)).data;

export const idText = (value: number | null | undefined) =>
  value === null || value === undefined ? undefined : String(value);

/** The unified id of a Pipedrive id, or nothing for none. */
export const remoteIdOf = (value: number | null | undefined) =>
  value === null || value === undefined ? undefined : RemoteId.parse(String(value));

/** The unified address of a Pipedrive address, or none when it holds nothing. */
export function addressOf(kind: Address['kind'], address: PostalAddress | null | undefined): readonly Address[] {
  if (address === null || address === undefined) return [];
  const street = [address.street_number, address.route].map(filled).filter((part) => part !== undefined);
  const parsed = Address.safeParse({
    kind,
    ...entry('line1', street.length > 0 ? street.join(' ') : filled(address.value)),
    ...entry('line2', filled(address.subpremise)),
    ...entry('city', filled(address.locality)),
    ...entry('region', filled(address.admin_area_level_1)),
    ...entry('postalCode', filled(address.postal_code)),
    ...entry('country', filled(address.country)),
  });
  return parsed.success && Object.keys(parsed.data).length > 1 ? [parsed.data] : [];
}

/** A Pipedrive id to send under `key`, or why the unified id at `path` cannot be one. */
export function idPart(path: string, key: string, id: string | undefined): Part {
  if (id === undefined) return { ok: true, value: {} };
  const sent = idSent(id);
  return sent.ok ? { ok: true, value: { [key]: sent.value } } : invalid(path, sent.message);
}

export function customSent(customFields: CustomFieldWrite | undefined): Part {
  if (customFields === undefined) return { ok: true, value: {} };
  const sent: [string, JsonObject[string]][] = [];
  for (const [key, change] of Object.entries(customFields)) {
    const written = writeValue(change);
    if (!written.ok) return invalid(`customFields.${key}`, written.message);
    sent.push([key, written.value]);
  }
  return { ok: true, value: { custom_fields: Object.fromEntries(sent) } };
}

/** The fields to empty for the unified fields named in `clear`: null, or the value `empty` gives for the field. */
export function clearedSent(unified: UnifiedFields, clear: readonly string[], empty: JsonObject = {}): JsonObject {
  const backing = Object.entries(unified).filter(([, field]) => clear.includes(field));
  return Object.fromEntries(backing.map(([key]) => [key, empty[key] ?? null]));
}
