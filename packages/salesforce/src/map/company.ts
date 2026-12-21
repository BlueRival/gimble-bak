// How Salesforce accounts become unified companies and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_account.htm (Name, Website, Industry, Description, NumberOfEmployees, AnnualRevenue,
// ParentId, OwnerId, Phone, Fax; BillingStreet and ShippingStreet are text areas, and the other parts of the two
// addresses are fields of their own)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (CreatedDate, SystemModstamp)
import { Address, Company, type CompanyUpdate, Decimal, type JsonObject, PhoneNumber } from 'gimble';
import { normalizeDomain, type Outcome } from 'gimble/connector';
import type { SObject } from '../vendor/sobject.js';
import { accountUnified } from './account.js';
import {
  clearedSent,
  currencyOf,
  customSent,
  entry,
  invalid,
  joinParts,
  keptPart,
  numberAt,
  type Part,
  readCustom,
  sameCurrency,
  text,
  type View,
  writableAmount,
} from './record.js';
import { instantOf } from './time.js';

/** The unified fields that are one text field each, with the field. */
const textFields = {
  name: 'Name',
  website: 'Website',
  industry: 'Industry',
  description: 'Description',
  parentCompanyId: 'ParentId',
  ownerId: 'OwnerId',
} as const;

/** The two addresses of an account, by kind, with the prefix of their fields. */
const addressKinds = { billing: 'Billing', shipping: 'Shipping' } as const;
const addressParts = ['Street', 'City', 'State', 'PostalCode', 'Country', 'CountryCode'] as const;

function phonesOf(record: SObject): readonly PhoneNumber[] {
  const work = PhoneNumber.safeParse({ number: text(record, 'Phone'), kind: 'work', primary: true });
  const fax = PhoneNumber.safeParse({ number: text(record, 'Fax'), kind: 'fax', primary: false });
  return [work, fax].flatMap((parsed) => (parsed.success ? [parsed.data] : []));
}

function addressOf(record: SObject, kind: keyof typeof addressKinds): readonly Address[] {
  const prefix = addressKinds[kind];
  const lines = (text(record, `${prefix}Street`) ?? '').split('\n').map((line) => line.trim());
  const [line1, line2, ...rest] = lines.filter((line) => line !== '');
  const parsed = Address.safeParse({
    kind,
    ...entry('line1', line1),
    ...entry('line2', line2),
    ...entry('line3', rest.length > 0 ? rest.join(' ') : undefined),
    ...entry('city', text(record, `${prefix}City`)),
    ...entry('region', text(record, `${prefix}State`)),
    ...entry('postalCode', text(record, `${prefix}PostalCode`)),
    ...entry('country', text(record, `${prefix}Country`)),
    ...entry('countryCode', text(record, `${prefix}CountryCode`)),
  });
  return parsed.success && Object.keys(parsed.data).length > 1 ? [parsed.data] : [];
}

function detailsOf(record: SObject, view: View) {
  const website = text(record, 'Website');
  const employees = numberAt(record, 'NumberOfEmployees');
  const revenue = Decimal.safeParse(String(numberAt(record, 'AnnualRevenue')));
  const currency = currencyOf(record, view.settings);
  return {
    ...Object.fromEntries(
      Object.entries(textFields).flatMap(([field, key]) => {
        const value = text(record, key);
        return value === undefined ? [] : [[field, value] as const];
      }),
    ),
    ...entry('domain', website === undefined ? undefined : normalizeDomain(website)),
    ...entry(
      'employeeCount',
      employees !== undefined && Number.isInteger(employees) && employees >= 0 ? employees : undefined,
    ),
    ...entry('annualRevenue', revenue.success ? { amount: revenue.data, ...entry('currency', currency) } : undefined),
  };
}

/** The unified company of an account. Accounts have no status, so every one is active. */
export function companyOf(record: SObject, view: View): Company {
  return Company.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    name: text(record, 'Name') ?? record.Id,
    ...detailsOf(record, view),
    emails: [],
    phones: phonesOf(record),
    addresses: [...addressOf(record, 'billing'), ...addressOf(record, 'shipping')],
    status: 'active',
  });
}

function detailsSent(changes: CompanyUpdate, view: View): Part {
  const { annualRevenue, employeeCount } = changes;
  if (annualRevenue !== undefined && !writableAmount(annualRevenue.currency, view.settings)) {
    return invalid('annualRevenue', sameCurrency);
  }
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  const value = {
    ...Object.fromEntries(texts),
    ...entry('NumberOfEmployees', employeeCount),
    ...entry('AnnualRevenue', annualRevenue === undefined ? undefined : Number(annualRevenue.amount)),
  };
  return { ok: true, value };
}

/** The one item of each kind, or nothing when an item has another kind or shares its kind with another. */
function oneOfEach<T extends { readonly kind: string }>(items: readonly T[], kinds: readonly string[]) {
  const found = new Map(items.map((item) => [item.kind, item]));
  const fits = found.size === items.length && [...found.keys()].every((kind) => kinds.includes(kind));
  return fits ? found : undefined;
}

const onePhone = 'Salesforce keeps one work number and one fax number on an account. Give at most one of each.';

function phonesSent(phones: CompanyUpdate['phones'], view: View): Part {
  if (phones === undefined) return { ok: true, value: {} };
  const found = oneOfEach(phones, ['work', 'fax']);
  if (found === undefined) return invalid('phones', onePhone);
  return keptPart('phones', { Phone: found.get('work')?.number ?? null, Fax: found.get('fax')?.number ?? null }, view);
}

const oneAddress = 'Salesforce keeps one billing and one shipping address on an account. Give at most one of each.';

/** The lines of an address as one street, a line on each row. */
function streetOf({ line1, line2, line3 }: Partial<Address>): string | undefined {
  const lines = [line1, line2, line3].filter((line) => line !== undefined && line !== '');
  return lines.length > 0 ? lines.join('\n') : undefined;
}

function addressFields(kind: keyof typeof addressKinds, address: Partial<Address>): JsonObject {
  const prefix = addressKinds[kind];
  const values = [streetOf(address), address.city, address.region, address.postalCode, address.country];
  const all = [...values, address.countryCode];
  return Object.fromEntries(addressParts.map((part, index) => [`${prefix}${part}`, all[index] ?? null]));
}

function addressesSent(addresses: CompanyUpdate['addresses'], view: View): Part {
  if (addresses === undefined) return { ok: true, value: {} };
  const found = oneOfEach(addresses, Object.keys(addressKinds));
  if (found === undefined) return invalid('addresses', oneAddress);
  const fields = {
    ...addressFields('billing', found.get('billing') ?? {}),
    ...addressFields('shipping', found.get('shipping') ?? {}),
  };
  return keptPart('addresses', fields, view);
}

/** The account fields to send for a create or an update of a company. The fields to clear are emptied first. */
export function accountSent(changes: CompanyUpdate, view: View, clear: readonly string[] = []): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(accountUnified, clear, view) },
    detailsSent(changes, view),
    phonesSent(changes.phones, view),
    addressesSent(changes.addresses, view),
    customSent(changes.customFields, view),
  ]);
}
