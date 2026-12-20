// How HubSpot company records become unified companies and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide
// https://knowledge.hubspot.com/properties/hubspot-crm-default-company-properties
import {
  Address,
  Company,
  type CompanyUpdate,
  CountryCode,
  Decimal,
  type FieldDefinition,
  Instant,
  PhoneNumber,
} from 'gimble';
import { type Failure, fail, normalizeDomain, type Outcome, type TenantSettings } from 'gimble/connector';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import { readValue, writeValue } from './values.js';

/** The field definitions and settings of the tenant that the mapping needs. */
export interface View {
  readonly definitions: readonly FieldDefinition[];
  readonly settings: TenantSettings;
}
type Properties = VendorRecord['properties'];
type Sent = Readonly<Record<string, string>>;

/** The parts of the one address HubSpot keeps on a company, by unified address field. */
const addressProperties = {
  line1: 'address',
  line2: 'address2',
  city: 'city',
  region: 'state',
  postalCode: 'zip',
  country: 'country',
  countryCode: 'hs_country_code',
} as const;

/** The company properties that back unified fields, by property name. */
export const companyUnified: UnifiedProperties = {
  name: 'name',
  domain: 'domain',
  website: 'website',
  industry: 'industry',
  description: 'description',
  numberofemployees: 'employeeCount',
  annualrevenue: 'annualRevenue',
  hs_parent_company_id: 'parentCompanyId',
  hubspot_owner_id: 'ownerId',
  phone: 'phones',
  ...Object.fromEntries(Object.values(addressProperties).map((name) => [name, 'addresses'])),
  createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

/** The unified fields that are one text property each, with the property. */
const textProperties = {
  name: 'name',
  website: 'website',
  industry: 'industry',
  description: 'description',
  ownerId: 'hubspot_owner_id',
} as const;

function text(properties: Properties, key: string): string | undefined {
  const value = properties[key];
  return value === null || value === undefined || value.trim() === '' ? undefined : value;
}

const entry = <T>(key: string, value: T | undefined) => (value === undefined ? {} : { [key]: value });

/** The non-empty text properties named in a table, by the field the table gives them. */
function texts(properties: Properties, table: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(table).flatMap(([field, key]) => {
      const value = text(properties, key);
      return value === undefined ? [] : [[field, value]];
    }),
  );
}

function addressOf(properties: Properties): readonly Address[] {
  const found = texts(properties, addressProperties);
  if (Object.keys(found).length === 0) return [];
  const code = CountryCode.safeParse(found['countryCode']);
  const parsed = Address.safeParse({ kind: 'other', ...found, countryCode: code.success ? code.data : undefined });
  return parsed.success ? [parsed.data] : [];
}

function phonesOf(properties: Properties): readonly PhoneNumber[] {
  const parsed = PhoneNumber.safeParse({ number: text(properties, 'phone'), kind: 'work', primary: true });
  return parsed.success ? [parsed.data] : [];
}

function countOf(value: string | undefined) {
  return value !== undefined && /^[0-9]+$/.test(value) ? Number(value) : undefined;
}

function revenueOf(value: string | undefined, { defaultCurrency }: TenantSettings) {
  const amount = Decimal.safeParse(value);
  return amount.success ? { amount: amount.data, ...entry('currency', defaultCurrency) } : undefined;
}

function customFieldsOf(properties: Properties, { definitions, settings }: View) {
  const custom = definitions.filter((definition) => definition.unifiedField === undefined);
  const values = custom.map((definition) => {
    const value = readValue(definition, properties[definition.key], settings.defaultCurrency);
    return [definition.key, value] as const;
  });
  return Object.fromEntries(values.filter(([, value]) => value !== undefined));
}

const instant = (value: string | undefined) => {
  const parsed = Instant.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

function detailsOf(properties: Properties, settings: TenantSettings) {
  const domain = text(properties, 'domain');
  return {
    ...texts(properties, textProperties),
    ...entry('domain', domain === undefined ? undefined : normalizeDomain(domain)),
    ...entry('employeeCount', countOf(text(properties, 'numberofemployees'))),
    ...entry('annualRevenue', revenueOf(text(properties, 'annualrevenue'), settings)),
    ...entry('parentCompanyId', text(properties, 'hs_parent_company_id')),
  };
}

/** The unified company of a HubSpot company record. */
export function companyOf(record: VendorRecord, view: View): Company {
  const { properties } = record;
  const details = detailsOf(properties, view.settings);
  return Company.parse({
    id: record.id,
    ...entry('createdAt', instant(record.createdAt)),
    ...entry('updatedAt', instant(record.updatedAt)),
    ...details,
    name: details['name'] ?? details['domain'] ?? record.id,
    emails: [],
    phones: phonesOf(properties),
    addresses: addressOf(properties),
    status: 'active',
    customFields: customFieldsOf(properties, view),
  });
}

const invalid = (path: string, message: string) => fail('validation_failed', message, { issues: [{ path, message }] });

function phoneProperties(phones: CompanyUpdate['phones']): Outcome<Sent> {
  if (phones === undefined) return { ok: true, value: {} };
  const [first, ...rest] = phones;
  if (rest.length > 0) return invalid('phones', 'HubSpot keeps one phone number on a company. Give at most one.');
  return { ok: true, value: { phone: first?.number ?? '' } };
}

function addressPropertiesOf(addresses: CompanyUpdate['addresses']): Outcome<Sent> {
  if (addresses === undefined) return { ok: true, value: {} };
  const [first, ...rest] = addresses;
  if (rest.length > 0) return invalid('addresses', 'HubSpot keeps one address on a company. Give at most one.');
  const parts = Object.entries(addressProperties).map(([field, key]) => {
    const value = first === undefined ? undefined : Object.entries(first).find(([name]) => name === field)?.[1];
    return [key, typeof value === 'string' ? value : ''] as const;
  });
  return { ok: true, value: Object.fromEntries(parts) };
}

const sameCurrency = 'HubSpot keeps amounts in the currency of the account. Give the amount in that currency.';

function detailProperties(changes: CompanyUpdate, { defaultCurrency }: TenantSettings): Outcome<Sent> {
  const { annualRevenue, employeeCount, domain } = changes;
  if (annualRevenue?.currency !== undefined && annualRevenue.currency !== defaultCurrency) {
    return invalid('annualRevenue', sameCurrency);
  }
  const named = Object.entries(textProperties).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  const value = {
    ...Object.fromEntries(named),
    ...entry('domain', domain),
    ...entry('numberofemployees', employeeCount === undefined ? undefined : String(employeeCount)),
    ...entry('annualrevenue', annualRevenue?.amount),
  };
  return { ok: true, value };
}

function customProperties(changes: CompanyUpdate, { defaultCurrency }: TenantSettings): Outcome<Sent> {
  const sent: [string, string][] = [];
  for (const [key, change] of Object.entries(changes.customFields ?? {})) {
    const written = writeValue(change, defaultCurrency);
    if (!written.ok) return invalid(`customFields.${key}`, written.message);
    sent.push([key, written.text]);
  }
  return { ok: true, value: Object.fromEntries(sent) };
}

/** The properties to empty for the unified fields named in `clear`. */
function clearedProperties(clear: readonly string[]): Sent {
  const backing = Object.entries(companyUnified).filter(([, field]) => clear.includes(field));
  return Object.fromEntries(backing.map(([key]) => [key, '']));
}

/** The HubSpot properties to send for a create or an update of a company. */
export function companyProperties(changes: CompanyUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  const parts = [
    detailProperties(changes, view.settings),
    phoneProperties(changes.phones),
    addressPropertiesOf(changes.addresses),
    customProperties(changes, view.settings),
  ];
  const failed = parts.find((part): part is Failure => !part.ok);
  if (failed !== undefined) return failed;
  const sent = parts.flatMap((part) => (part.ok ? Object.entries(part.value) : []));
  return { ok: true, value: { ...clearedProperties(clear), ...Object.fromEntries(sent) } };
}
