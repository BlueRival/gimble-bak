// What the mappings of every Pipedrive object share, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizations/{id}: standard fields at the top,
// custom fields in custom_fields by field code)
import type { CustomFields, FieldDefinition, JsonObject } from 'gimble';
import { fail, type Outcome, type TenantSettings } from 'gimble/connector';
import { FieldValue, FieldValues } from '../vendor/value.js';
import { readValue } from './values.js';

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
