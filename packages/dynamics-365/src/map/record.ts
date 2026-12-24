// What the mappings of every table share, written from:
// webapi/query/select-columns (a record holds its columns by logical name, standard and custom alike)
// reference/entities/transactioncurrency (isocurrencycode; a record names its currency in transactioncurrencyid)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type {
  CurrencyCode,
  CustomFieldChange,
  CustomFields,
  CustomFieldWrite,
  FieldDefinition,
  JsonObject,
  JsonValue,
  Money,
} from '@gimble/server';
import { CurrencyCode as Currency, Decimal } from '@gimble/server';
import { fail, type Outcome, type TenantSettings } from '@gimble/server/connector';
import { z } from 'zod';
import { lookupTableAt } from '../api.js';
import { objectTypeOf, type Table, tableOf } from '../tables.js';
import type { Row } from '../vendor/record.js';
import type { UnifiedFields } from './fields.js';
import { linkSent, type Relationship, unlinked } from './links.js';
import { readValue, writeValue } from './values.js';

/** What the mapping needs to know about the organization. */
export interface View {
  readonly definitions: readonly FieldDefinition[];
  readonly settings: TenantSettings;
  /** The id of each currency by code, read when a write names one. */
  readonly currencies?: ReadonlyMap<string, string>;
  /** The relationships of the table, read when a write sets a custom field that points to a record. */
  readonly relationships?: readonly Relationship[];
}

/** One part of the body of a write, or the reason it cannot be sent. */
export type Part = Outcome<JsonObject>;

export const entry = <T>(key: string, value: T | undefined) => (value === undefined ? {} : { [key]: value });

export const invalid = (path: string, message: string) =>
  fail('validation_failed', message, { issues: [{ path, message }] });

const valueAt = (record: Row, key: string): JsonValue | undefined =>
  Object.entries(record).find(([name]) => name === key)?.[1];

/** The text of a column, or nothing for an empty one. */
export function text(record: Row, key: string): string | undefined {
  const value = valueAt(record, key);
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

export function numberAt(record: Row, key: string): number | undefined {
  const value = valueAt(record, key);
  return typeof value === 'number' ? value : undefined;
}

/** The most a whole-number column holds. */
const mostWhole = 2_147_483_647;

/** A count in a column: a whole number, zero or more. */
export function countAt(record: Row, key: string): number | undefined {
  const value = numberAt(record, key);
  return value !== undefined && Number.isInteger(value) && value >= 0 && value <= mostWhole ? value : undefined;
}

/** The key of the option a choice holds: its number. */
export const optionAt = (record: Row, key: string) => numberAt(record, key)?.toString();

const lookupColumn = (key: string) => `_${key}_value`;

/** The id a lookup holds. */
export const linkedId = (record: Row, key: string) => text(record, lookupColumn(key));

/** The unified object a lookup points to, when it can point to several tables. */
export const linkedType = (record: Row, key: string) => objectTypeOf(text(record, lookupTableAt(lookupColumn(key))));

/** The column to read for a field: a lookup is read under another name. */
export const columnOf = ({ key, type }: Pick<FieldDefinition, 'key' | 'type'>) =>
  type === 'reference' || type === 'user' ? lookupColumn(key) : key;

const Held = z.looseObject({ isocurrencycode: Currency });

/** The currency of the amounts of a record: its own, else that of the organization. */
export const currencyOf = (record: Row, settings: TenantSettings): CurrencyCode | undefined =>
  Held.safeParse(valueAt(record, 'transactioncurrencyid')).data?.isocurrencycode ?? settings.defaultCurrency;

export function amountAt(record: Row, key: string, { settings }: View) {
  const amount = Decimal.safeParse(String(numberAt(record, key))).data;
  return amount === undefined ? undefined : { amount, ...entry('currency', currencyOf(record, settings)) };
}

/** The values of the columns of a record that back no unified field. */
export function readCustom(record: Row, { definitions, settings }: View): CustomFields {
  const currency = currencyOf(record, settings);
  const values = definitions
    .filter(({ unifiedField }) => unifiedField === undefined)
    .flatMap((definition) => {
      const value = readValue(definition, valueAt(record, columnOf(definition)), currency);
      return value === undefined ? [] : [[definition.key, value] as const];
    });
  return Object.fromEntries(values);
}

/** Several parts of a body as one. */
export const merged = (parts: readonly JsonObject[]): JsonObject =>
  Object.fromEntries(parts.flatMap((part) => Object.entries(part)));

/** The parts of a write joined, or the first that failed. */
export function joinParts(parts: readonly Part[]): Part {
  let body: JsonObject = {};
  for (const part of parts) {
    if (!part.ok) return part;
    body = { ...body, ...part.value };
  }
  return { ok: true, value: body };
}

/** What a write of any object may hold that needs more than its own columns. */
export interface AnyChanges {
  readonly customFields?: CustomFieldWrite;
  readonly amount?: Money;
  readonly annualRevenue?: Money;
}

/** The currencies a write names, with where. */
export function currenciesNamed({ customFields, amount, annualRevenue }: AnyChanges) {
  const custom = Object.entries(customFields ?? {}).map(
    ([key, change]) => [`customFields.${key}`, change.type === 'money' ? change.value.currency : undefined] as const,
  );
  const unified = [['amount', amount?.currency] as const, ['annualRevenue', annualRevenue?.currency] as const];
  return [...unified, ...custom].flatMap(([path, code]) => (code === undefined ? [] : [{ path, code }]));
}

/** The currency of the record to send with its amounts, so that they are kept in the currency they name. */
export function currencySent({ currencies }: View, changes: AnyChanges): Part {
  const named = currenciesNamed(changes);
  const [first] = named;
  if (first === undefined) return { ok: true, value: {} };
  const other = named.find(({ code }) => code !== first.code);
  if (other !== undefined) {
    return invalid(other.path, 'A record keeps all its amounts in one currency. Give every amount in the same one.');
  }
  const id = currencies?.get(first.code);
  if (id === undefined) return invalid(first.path, `This CRM account does not use the currency ${first.code}.`);
  return { ok: true, value: { 'transactioncurrencyid@odata.bind': `/transactioncurrencies(${id})` } };
}

/** Whether a change of a custom field goes through a relationship. */
export function changesLink(key: string, change: CustomFieldChange, { definitions }: View): boolean {
  if (change.type !== 'clear') return change.type === 'reference' || change.type === 'user';
  const type = definitions.find((definition) => definition.key === key)?.type;
  return type === 'reference' || type === 'user';
}

/** The table a custom field points to. */
function targetOf(key: string, { definitions }: View): Table | undefined {
  const definition = definitions.find((each) => each.key === key);
  const objectType = definition?.type === 'user' ? 'user' : definition?.referenceTo?.[0];
  return objectType === undefined ? undefined : tableOf(objectType);
}

/** Points a custom field to a record, through the relationship to the table of that record. */
function customLinkSent(key: string, id: string, view: View): Part {
  const path = `customFields.${key}`;
  const table = targetOf(key, view);
  const found = view.relationships?.find((each) => each.column === key && each.table === table?.name);
  if (table === undefined || found === undefined) return invalid(path, 'This connection cannot set this link.');
  return linkSent(path, found.name, { table, id });
}

function customPart(key: string, change: CustomFieldChange, view: View): Part {
  if (!view.definitions.some((definition) => definition.key === key)) {
    const message = 'This CRM account has no field with this key. Read the field definitions for the keys.';
    return invalid(`customFields.${key}`, message);
  }
  if (change.type === 'reference') return customLinkSent(key, change.value.id, view);
  if (change.type === 'user') return customLinkSent(key, change.value, view);
  if (changesLink(key, change, view)) return { ok: true, value: unlinked(view.relationships ?? [], key) };
  return { ok: true, value: { [key]: writeValue(change) } };
}

export const customSent = ({ customFields }: AnyChanges, view: View): Part =>
  joinParts(Object.entries(customFields ?? {}).map(([key, change]) => customPart(key, change, view)));

/** The number of an option, from its key. */
export function optionSent(path: string, column: string, key: string | undefined): Part {
  if (key === undefined) return { ok: true, value: {} };
  if (!/^-?\d+$/.test(key)) return invalid(path, 'Give the key of an option. The field definition lists the options.');
  return { ok: true, value: { [column]: Number(key) } };
}

/** The columns behind the unified fields named in `clear`, each emptied. `links` are those that point to a record. */
export function clearedSent(
  unified: UnifiedFields,
  clear: readonly string[],
  links: readonly Relationship[] = [],
): JsonObject {
  const columns = Object.entries(unified).flatMap(([key, field]) => (clear.includes(field) ? [key] : []));
  const isLink = (column: string) => links.some((each) => each.column === column);
  const plain = Object.fromEntries(columns.filter((column) => !isLink(column)).map((column) => [column, null]));
  return merged([plain, ...columns.map((column) => unlinked(links, column))]);
}
