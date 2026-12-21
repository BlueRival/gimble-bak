// How Salesforce accounts become unified companies and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_account.htm (Name, Website, Industry, Description, NumberOfEmployees, AnnualRevenue,
// ParentId, OwnerId, Phone, Fax; BillingStreet and ShippingStreet are text areas, and the other parts of the two
// addresses are fields of their own)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (CreatedDate, SystemModstamp)
import { Company, type CompanyUpdate, Decimal, type JsonObject } from 'gimble';
import { normalizeDomain, type Outcome } from 'gimble/connector';
import type { SObject } from '../vendor/sobject.js';
import { accountPoints, accountUnified } from './account.js';
import {
  clearedSent,
  currencyOf,
  customSent,
  entry,
  invalid,
  joinParts,
  numberAt,
  type Part,
  readCustom,
  sameCurrency,
  text,
  type View,
  writableAmount,
} from './record.js';
import { addressesOf, addressesSent, phonesOf, phonesSent } from './points.js';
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
    phones: phonesOf(record, accountPoints.phones),
    addresses: addressesOf(record, accountPoints.addresses),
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

/** The account fields to send for a create or an update of a company. The fields to clear are emptied first. */
export function accountSent(changes: CompanyUpdate, view: View, clear: readonly string[] = []): Outcome<JsonObject> {
  return joinParts([
    { ok: true, value: clearedSent(accountUnified, clear, view) },
    detailsSent(changes, view),
    phonesSent(changes.phones, accountPoints, view),
    addressesSent(changes.addresses, accountPoints, view),
    customSent(changes.customFields, view),
  ]);
}
