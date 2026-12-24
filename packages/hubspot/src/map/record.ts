// What the mappings of every HubSpot object share, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide
import { Address, CountryCode, type CustomFieldWrite, type FieldDefinition, Instant } from '@gimble/server';
import { fail, type Outcome, type TenantSettings } from '@gimble/server/connector';
import type { Link, LinkSource, LinkTarget } from '../links.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import { readValue, writeValue } from './values.js';

/** The field definitions and settings of the tenant that the mapping needs. */
export interface View {
  readonly definitions: readonly FieldDefinition[];
  readonly settings: TenantSettings;
}
export type Properties = VendorRecord['properties'];
/** The properties to send, by property name. */
export type Sent = Readonly<Record<string, string>>;
/** The properties of one address, by unified address field. */
export type AddressProperties = Readonly<Partial<Record<keyof Address, string>>>;

/** The text of a property, absent when it is empty. */
export function text(properties: Properties, key: string): string | undefined {
  const value = properties[key];
  return value === null || value === undefined || value.trim() === '' ? undefined : value;
}

export const entry = <T>(key: string, value: T | undefined) => (value === undefined ? {} : { [key]: value });

/** The non-empty text properties named in a table, by the field the table gives them. */
export function texts(
  properties: Properties,
  table: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(table).flatMap(([field, key]) => {
      const value = text(properties, key);
      return value === undefined ? [] : [[field, value]];
    }),
  );
}

/** The one address a record keeps in the properties of `table`, if any part of it is filled. */
export function addressOf(properties: Properties, table: AddressProperties): readonly Address[] {
  const found = texts(properties, table);
  if (Object.keys(found).length === 0) return [];
  const code = CountryCode.safeParse(found['countryCode']);
  const parsed = Address.safeParse({
    kind: 'other',
    ...found,
    ...entry('countryCode', code.success ? code.data : undefined),
  });
  return parsed.success ? [parsed.data] : [];
}

/** The text fields being written that a table names, by the property the table gives them. */
export function textSent<V>(changes: Readonly<Record<string, V>>, table: Readonly<Record<string, string>>): Sent {
  const named = Object.entries(table).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  return Object.fromEntries(named);
}

export const instant = (value: string | undefined) => {
  const parsed = Instant.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

/** The values of the custom fields of a record. */
export function customFieldsOf(properties: Properties, { definitions, settings }: View) {
  const custom = definitions.filter((definition) => definition.unifiedField === undefined);
  const values = custom.map((definition) => {
    const value = readValue(definition, properties[definition.key], settings.defaultCurrency);
    return [definition.key, value] as const;
  });
  return Object.fromEntries(values.filter(([, value]) => value !== undefined));
}

/** The fields every unified record has, from the record HubSpot returns. */
export function metaOf(record: VendorRecord, view: View) {
  return {
    id: record.id,
    ...entry('createdAt', instant(record.createdAt)),
    ...entry('updatedAt', instant(record.updatedAt)),
    customFields: customFieldsOf(record.properties, view),
  };
}

export const invalid = (path: string, message: string) =>
  fail('validation_failed', message, { issues: [{ path, message }] });

/** The properties of the one address a record keeps, emptied where the address has no value. */
export function addressSent(
  addresses: readonly Address[] | undefined,
  table: AddressProperties,
  message: string,
): Outcome<Sent> {
  if (addresses === undefined) return { ok: true, value: {} };
  const [first, ...rest] = addresses;
  if (rest.length > 0) return invalid('addresses', message);
  const parts = Object.entries(table).map(([field, key]) => {
    const value = first === undefined ? undefined : Object.entries(first).find(([name]) => name === field)?.[1];
    return [key, typeof value === 'string' ? value : ''] as const;
  });
  return { ok: true, value: Object.fromEntries(parts) };
}

/** The properties of the custom fields being written. */
export function customSent(
  customFields: CustomFieldWrite | undefined,
  { defaultCurrency }: TenantSettings,
): Outcome<Sent> {
  const sent: [string, string][] = [];
  for (const [key, change] of Object.entries(customFields ?? {})) {
    const written = writeValue(change, defaultCurrency);
    if (!written.ok) return invalid(`customFields.${key}`, written.message);
    sent.push([key, written.text]);
  }
  return { ok: true, value: Object.fromEntries(sent) };
}

/** The properties to empty for the unified fields named in `clear`. */
export function clearedSent(unified: UnifiedProperties, clear: readonly string[]): Sent {
  const backing = Object.entries(unified).filter(([, field]) => clear.includes(field));
  return Object.fromEntries(backing.map(([key]) => [key, '']));
}

/** Joins the parts of a write, or returns the first that failed, after emptying the fields named in `clear`. */
export function joinSent(unified: UnifiedProperties, clear: readonly string[], parts: readonly Outcome<Sent>[]) {
  const sent: [string, string][] = [];
  for (const part of parts) {
    if (!part.ok) return part;
    sent.push(...Object.entries(part.value));
  }
  return { ok: true, value: { ...clearedSent(unified, clear), ...Object.fromEntries(sent) } } as const;
}

/** What a create sends on top of the properties of the fields, and what the record it makes links to. */
export interface Created<L> {
  /** Properties the connector sets, such as the time an activity happened. */
  readonly properties: Sent;
  /** The records to associate the new record with, each with the default association type. */
  readonly associations: readonly { readonly id: string; readonly typeId: number }[];
  readonly linked: L;
}

/** The links with the target of each, or the refusal of the first one that cannot be made. */
export function linksTo(
  links: readonly Link[],
  { targets, refusal }: LinkSource,
): Outcome<readonly { readonly id: string; readonly target: LinkTarget }[]> {
  const found: { readonly id: string; readonly target: LinkTarget }[] = [];
  for (const [index, { objectType, id }] of links.entries()) {
    const target = targets.find((candidate) => candidate.objectType === objectType);
    if (target === undefined) return invalid(`links.${index}`, refusal);
    found.push({ id, target });
  }
  return { ok: true, value: found };
}

/** What the create of an activity sends to link it: one association of the default type per link. */
export function linksCreated(links: readonly Link[], source: LinkSource): Outcome<Created<readonly Link[]>> {
  const found = linksTo(links, source);
  if (!found.ok) return found;
  const associations = found.value.map(({ id, target }) => ({ id, typeId: target.typeId }));
  return { ok: true, value: { properties: {}, associations, linked: links } };
}
