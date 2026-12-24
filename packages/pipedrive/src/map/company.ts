// How Pipedrive organizations become unified companies and back, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /organizations/{id}: the fields, the
// address object, "To clear the address, send an empty object")
import type { Address, Company, CompanyUpdate, JsonObject } from '@gimble/server';
import { RemoteId } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Organization } from '../vendor/organization.js';
import type { UnifiedFields } from './fields.js';
import {
  addressOf,
  clearedSent,
  customSent,
  entry,
  filled,
  idPart,
  idText,
  invalid,
  joinParts,
  type Part,
  readCustom,
  remoteIdOf,
  type View,
} from './record.js';
import { v2Instant } from './time.js';

/** The organization fields that back unified fields, by field code. */
export const companyUnified: UnifiedFields = {
  id: 'id',
  name: 'name',
  website: 'website',
  industry: 'industry',
  employee_count: 'employeeCount',
  owner_id: 'ownerId',
  address: 'addresses',
  add_time: 'createdAt',
  update_time: 'updatedAt',
};

export function companyOf(organization: Organization, view: View): Company {
  const { id, name, website, industry, employee_count: employees, owner_id: owner } = organization;
  return {
    id: RemoteId.parse(String(id)),
    ...entry('createdAt', v2Instant(organization.add_time)),
    ...entry('updatedAt', v2Instant(organization.update_time)),
    customFields: readCustom(organization, view),
    name: name ?? '',
    ...entry('website', filled(website)),
    ...entry('industry', industry === 0 ? undefined : idText(industry)),
    ...entry('employeeCount', employees ?? undefined),
    ...entry('ownerId', remoteIdOf(owner)),
    emails: [],
    phones: [],
    addresses: addressOf('other', organization.address),
    status: 'active',
  };
}

/** The parts of an address Pipedrive keeps, by unified address field. */
const addressParts = {
  line1: 'route',
  line2: 'subpremise',
  city: 'locality',
  region: 'admin_area_level_1',
  postalCode: 'postal_code',
  country: 'country',
} as const;

/** The address to send. Pipedrive takes the parts only with the full address in `value`, and `{}` clears it. */
function addressSent(addresses: readonly Address[] | undefined): Part {
  if (addresses === undefined) return { ok: true, value: {} };
  const [first, ...rest] = addresses;
  if (rest.length > 0) return invalid('addresses', 'This CRM keeps one address on a company. Send at most one.');
  if (first === undefined) return { ok: true, value: { address: {} } };
  const parts = Object.entries(addressParts).flatMap(([field, key]) => {
    const value = Object.entries(first).find(([name]) => name === field)?.[1];
    return typeof value === 'string' && value !== '' ? [[key, value] as const] : [];
  });
  const text = [first.line1, first.line2, first.line3, first.city, first.region, first.postalCode, first.country];
  const value = text.filter((part) => part !== undefined && part !== '').join(', ');
  return { ok: true, value: { address: { value, ...Object.fromEntries(parts) } } };
}

/** Pipedrive refuses null for these. No industry has the id 0. */
const emptyCompany = { address: {}, website: '', industry: 0 };

/** The body of a create or an update of an organization. */
export function organizationSent(changes: CompanyUpdate, _view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { name, website, employeeCount } = changes;
  const plain = { ...entry('name', name), ...entry('website', website), ...entry('employee_count', employeeCount) };
  return joinParts(clearedSent(companyUnified, clear, emptyCompany), [
    { ok: true, value: plain },
    idPart('industry', 'industry', changes.industry),
    idPart('ownerId', 'owner_id', changes.ownerId),
    addressSent(changes.addresses),
    customSent(changes.customFields),
  ]);
}
