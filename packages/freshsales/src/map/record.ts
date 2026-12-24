// What the mappings of every record share, written from these sections of https://developers.freshworks.com/crm/api/:
// #create_contact (standard fields at the top, custom ones in custom_field)
// #schema (an empty field is null)
import {
  type CustomFields,
  type CustomFieldWrite,
  Decimal,
  type FieldDefinition,
  type JsonObject,
  type JsonValue,
} from '@gimble/server';
import { fail, type Outcome, type TenantSettings } from '@gimble/server/connector';
import { z } from 'zod';
import { Id, type Row } from '../vendor/record.js';
import type { UnifiedFields } from './fields.js';
import { instantOf } from './time.js';
import { idSent, readValue, writeValue } from './values.js';

/** What the mapping needs to know about the account. */
export interface View {
  readonly definitions: readonly FieldDefinition[];
  readonly settings: TenantSettings;
}

/** What an update needs beside its changes: the fields to empty, and the record as it is when the kind asks for it. */
export interface Edit {
  readonly clear: readonly string[];
  readonly current?: Row | undefined;
}

/** One part of the body of a write, or the reason it cannot be sent. */
export type Part = Outcome<JsonObject>;

export const entry = <T>(key: string, value: T | undefined) => (value === undefined ? {} : { [key]: value });

export const invalid = (path: string, message: string) =>
  fail('validation_failed', message, { issues: [{ path, message }] });

export const valueAt = (record: Readonly<Record<string, JsonValue>>, key: string): JsonValue | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

/** The text of a field, or nothing for an empty one. */
export function text(record: Row, key: string): string | undefined {
  const value = valueAt(record, key);
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** An amount or a number, which comes as a number or as a text such as "23456.0". */
export function decimalAt(record: Row, key: string): Decimal | undefined {
  const value = valueAt(record, key);
  return typeof value === 'number' || typeof value === 'string' ? Decimal.safeParse(String(value)).data : undefined;
}

/** The id in a field that links to a record or an option. */
export const linkedId = (record: Row, key: string) => Id.safeParse(valueAt(record, key)).data;

const Linked = z.array(z.looseObject({ id: Id }));
/** The records kept in a field, each with its id. */
export const linkedRows = (value: JsonValue | undefined) => Linked.safeParse(value).data;

const Customs = z.record(z.string(), z.json());

/** The values of the fields of a record that back no unified field. */
function readCustom(record: Row, { definitions }: View): CustomFields {
  const customs = Customs.safeParse(valueAt(record, 'custom_field')).data ?? {};
  const values = definitions
    .filter(({ unifiedField }) => unifiedField === undefined)
    .flatMap((definition) => {
      const value = readValue(definition, valueAt(definition.custom ? customs : record, definition.key));
      return value === undefined ? [] : [[definition.key, value] as const];
    });
  return Object.fromEntries(values);
}

/** What every record holds. */
export const baseOf = (record: Row, view: View) => ({
  id: record.id,
  ...entry('createdAt', instantOf(text(record, 'created_at'))),
  ...entry('updatedAt', instantOf(text(record, 'updated_at'))),
  customFields: readCustom(record, view),
});

/** The parts of a write joined, or the first that failed. */
export function joinParts(parts: readonly Part[]): Part {
  let body: JsonObject = {};
  for (const part of parts) {
    if (!part.ok) return part;
    body = { ...body, ...part.value };
  }
  return { ok: true, value: body };
}

const notAnId = 'This CRM keeps ids as whole numbers. Give the id as this CRM lists it.';

/** The id of a record or an option to send under `key`. */
export function idPart(path: string, key: string, id: string | undefined): Part {
  if (id === undefined) return { ok: true, value: {} };
  const sent = idSent(id);
  return sent === undefined ? invalid(path, notAnId) : { ok: true, value: { [key]: sent } };
}

/** The numbers of the records in a list of ids. */
export function idsSent(path: string, ids: readonly string[]): Outcome<readonly number[]> {
  const sent = ids.map(idSent);
  const wrong = sent.indexOf(undefined);
  if (wrong !== -1) return invalid(`${path}.${String(wrong)}`, notAnId);
  return { ok: true, value: sent.filter((id) => id !== undefined) };
}

export function customSent(customFields: CustomFieldWrite | undefined): Part {
  if (customFields === undefined) return { ok: true, value: {} };
  const sent: [string, JsonValue][] = [];
  for (const [key, change] of Object.entries(customFields)) {
    const value = writeValue(change);
    if (value === undefined) return invalid(`customFields.${key}`, notAnId);
    sent.push([key, value]);
  }
  return { ok: true, value: { custom_field: Object.fromEntries(sent) } };
}

/** The fields behind the unified fields named in `clear`, each emptied. */
export const clearedSent = (unified: UnifiedFields, clear: readonly string[]): Part => ({
  ok: true,
  value: Object.fromEntries(
    Object.entries(unified).flatMap(([key, field]) => (clear.includes(field) ? [[key, null]] : [])),
  ),
});
