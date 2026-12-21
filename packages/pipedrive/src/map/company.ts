// How Pipedrive organizations become unified companies and back, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /organizations/{id}: the fields, the
// address object, "To clear the address, send an empty object")
import { Address, type Company, type CompanyUpdate, type CustomFieldWrite, type JsonObject, RemoteId } from 'gimble';
import type { Outcome } from 'gimble/connector';
import type { Organization, OrganizationAddress } from '../vendor/organization.js';
import type { UnifiedFields } from './fields.js';
import { entry, invalid, joinParts, type Part, readCustom, type View } from './record.js';
import { v2Instant } from './time.js';
import { idSent, writeValue } from './values.js';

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

const filled = (value: string | null | undefined) =>
  value === null || value === undefined || value.trim() === '' ? undefined : value;

const idText = (value: number | null | undefined) =>
  value === null || value === undefined ? undefined : String(value);

function addressOf(address: OrganizationAddress | null | undefined): readonly Address[] {
  if (address === null || address === undefined) return [];
  const street = [address.street_number, address.route].map(filled).filter((part) => part !== undefined);
  const parsed = Address.safeParse({
    kind: 'other',
    ...entry('line1', street.length > 0 ? street.join(' ') : filled(address.value)),
    ...entry('line2', filled(address.subpremise)),
    ...entry('city', filled(address.locality)),
    ...entry('region', filled(address.admin_area_level_1)),
    ...entry('postalCode', filled(address.postal_code)),
    ...entry('country', filled(address.country)),
  });
  return parsed.success && Object.keys(parsed.data).length > 1 ? [parsed.data] : [];
}

export function companyOf(organization: Organization, view: View): Company {
  const { id, name, website, industry, employee_count: employees, owner_id: owner } = organization;
  return {
    id: RemoteId.parse(String(id)),
    ...entry('createdAt', v2Instant(organization.add_time)),
    ...entry('updatedAt', v2Instant(organization.update_time)),
    customFields: readCustom(organization, view),
    name: name ?? '',
    ...entry('website', filled(website)),
    ...entry('industry', idText(industry)),
    ...entry('employeeCount', employees ?? undefined),
    ...entry('ownerId', owner === null || owner === undefined ? undefined : RemoteId.parse(String(owner))),
    emails: [],
    phones: [],
    addresses: addressOf(organization.address),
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
  if (rest.length > 0) return invalid('addresses', 'Pipedrive keeps one address on a company. Send at most one.');
  if (first === undefined) return { ok: true, value: { address: {} } };
  const parts = Object.entries(addressParts).flatMap(([field, key]) => {
    const value = Object.entries(first).find(([name]) => name === field)?.[1];
    return typeof value === 'string' && value !== '' ? [[key, value] as const] : [];
  });
  const text = [first.line1, first.line2, first.line3, first.city, first.region, first.postalCode, first.country];
  const value = text.filter((part) => part !== undefined && part !== '').join(', ');
  return { ok: true, value: { address: { value, ...Object.fromEntries(parts) } } };
}

function idPart(path: string, key: string, id: string | undefined): Part {
  if (id === undefined) return { ok: true, value: {} };
  const sent = idSent(id);
  return sent.ok ? { ok: true, value: { [key]: sent.value } } : invalid(path, sent.message);
}

function customSent(customFields: CustomFieldWrite | undefined): Part {
  if (customFields === undefined) return { ok: true, value: {} };
  const sent: [string, JsonObject[string]][] = [];
  for (const [key, change] of Object.entries(customFields)) {
    const written = writeValue(change);
    if (!written.ok) return invalid(`customFields.${key}`, written.message);
    sent.push([key, written.value]);
  }
  return { ok: true, value: { custom_fields: Object.fromEntries(sent) } };
}

/** The fields to empty for the unified fields named in `clear`. An address is cleared with an empty object. */
function clearedSent(clear: readonly string[]): JsonObject {
  const backing = Object.entries(companyUnified).filter(([, field]) => clear.includes(field));
  return Object.fromEntries(backing.map(([key]) => [key, key === 'address' ? {} : null]));
}

/** The body of a create or an update of an organization. */
export function organizationSent(changes: CompanyUpdate, _view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { name, website, employeeCount } = changes;
  const plain = { ...entry('name', name), ...entry('website', website), ...entry('employee_count', employeeCount) };
  return joinParts(clearedSent(clear), [
    { ok: true, value: plain },
    idPart('industry', 'industry', changes.industry),
    idPart('ownerId', 'owner_id', changes.ownerId),
    addressSent(changes.addresses),
    customSent(changes.customFields),
  ]);
}
