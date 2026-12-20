// How HubSpot company records become unified companies and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide
// https://knowledge.hubspot.com/properties/hubspot-crm-default-company-properties
import { Company, type CompanyUpdate, Decimal, PhoneNumber } from 'gimble';
import { normalizeDomain, type Outcome, type TenantSettings } from 'gimble/connector';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  addressOf,
  addressSent,
  customSent,
  entry,
  invalid,
  joinSent,
  metaOf,
  type Properties,
  type Sent,
  text,
  texts,
  type View,
} from './record.js';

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
    ...metaOf(record, view),
    ...details,
    name: details['name'] ?? details['domain'] ?? record.id,
    emails: [],
    phones: phonesOf(properties),
    addresses: addressOf(properties, addressProperties),
    status: 'active',
  });
}

function phoneProperties(phones: CompanyUpdate['phones']): Outcome<Sent> {
  if (phones === undefined) return { ok: true, value: {} };
  const [first, ...rest] = phones;
  if (rest.length > 0) return invalid('phones', 'HubSpot keeps one phone number on a company. Give at most one.');
  return { ok: true, value: { phone: first?.number ?? '' } };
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

/** The HubSpot properties to send for a create or an update of a company. */
export function companyProperties(changes: CompanyUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  return joinSent(companyUnified, clear, [
    detailProperties(changes, view.settings),
    phoneProperties(changes.phones),
    addressSent(changes.addresses, addressProperties, 'HubSpot keeps one address on a company. Give at most one.'),
    customSent(changes.customFields, view.settings),
  ]);
}
