// How a Zoho CRM record keeps phone numbers and addresses: one field per kind of number, and one set of fields per kind
// of address, written from:
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/record/field.ts (Accounts: Phone, Fax,
// Billing_Street, Billing_City, Billing_State, Billing_Code, Billing_Country and the same for Shipping; Contacts: the
// same parts for Mailing and Other, with Zip in place of Code)
import { Address, type JsonObject, PhoneNumber } from '@gimble/server';
import type { Row } from '../vendor/record.js';
import { entry, invalid, keptPart, type Part, text, type View } from './record.js';

/** The field that holds the one number of each kind. The `work` number is the primary one. */
export type PhoneFields = Readonly<Partial<Record<PhoneNumber['kind'], string>>>;
/** The fields that hold the parts of one address: the street, city, state, postal code and country, in this order. */
export type AddressParts = readonly [street: string, city: string, state: string, code: string, country: string];
export type AddressFields = Readonly<Partial<Record<Address['kind'], AddressParts>>>;

/** The parts under one prefix, such as `Billing`, with the name the module gives the postal code. */
export const partsOf = (prefix: string, code: 'Code' | 'Zip'): AddressParts => [
  `${prefix}_Street`,
  `${prefix}_City`,
  `${prefix}_State`,
  `${prefix}_${code}`,
  `${prefix}_Country`,
];
/** The phone and address fields of one object, and the record it keeps them on, such as "a contact". */
export interface Points {
  readonly noun: string;
  readonly phones: PhoneFields;
  readonly addresses: AddressFields;
}

/** Every field behind the addresses. */
const addressFieldNames = (fields: AddressFields): readonly string[] => Object.values(fields).flat();

/** The unified field behind each phone and address field. */
export const pointsUnified = ({ phones, addresses }: Points): Readonly<Record<string, 'phones' | 'addresses'>> => ({
  ...Object.fromEntries(Object.values(phones).map((name) => [name, 'phones'])),
  ...Object.fromEntries(addressFieldNames(addresses).map((name) => [name, 'addresses'])),
});

export function phonesOf(record: Row, fields: PhoneFields): readonly PhoneNumber[] {
  return Object.entries(fields).flatMap(([kind, key]) => {
    const parsed = PhoneNumber.safeParse({ number: text(record, key), kind, primary: kind === 'work' });
    return parsed.success ? [parsed.data] : [];
  });
}

function addressOf(record: Row, kind: string, parts: AddressParts): readonly Address[] {
  const [street, city, state, code, country] = parts;
  const lines = (text(record, street) ?? '').split('\n').map((line) => line.trim());
  const [line1, line2, ...rest] = lines.filter((line) => line !== '');
  const parsed = Address.safeParse({
    kind,
    ...entry('line1', line1),
    ...entry('line2', line2),
    ...entry('line3', rest.length > 0 ? rest.join(' ') : undefined),
    ...entry('city', text(record, city)),
    ...entry('region', text(record, state)),
    ...entry('postalCode', text(record, code)),
    ...entry('country', text(record, country)),
  });
  return parsed.success && Object.keys(parsed.data).length > 1 ? [parsed.data] : [];
}

export const addressesOf = (record: Row, fields: AddressFields): readonly Address[] =>
  Object.entries(fields).flatMap(([kind, parts]) => addressOf(record, kind, parts));

/** The one item of each kind, or nothing when an item has another kind or shares its kind with another. */
function oneOfEach<T extends { readonly kind: string }>(items: readonly T[], kinds: readonly string[]) {
  const found = new Map(items.map((item) => [item.kind, item]));
  const fits = found.size === items.length && [...found.keys()].every((kind) => kinds.includes(kind));
  return fits ? found : undefined;
}

const oneEach = (things: string, kinds: readonly string[], noun: string) =>
  `This CRM keeps one ${things} of each of these kinds on ${noun}: ${kinds.join(', ')}. ` +
  'Give at most one of each, and no other kind.';

/** The phone fields to send. Every kind the list leaves out is emptied. */
export function phonesSent(phones: readonly PhoneNumber[] | undefined, points: Points, view: View): Part {
  if (phones === undefined) return { ok: true, value: {} };
  const kinds = Object.keys(points.phones);
  const found = oneOfEach(phones, kinds);
  if (found === undefined) return invalid('phones', oneEach('number', kinds, points.noun));
  const fields = Object.entries(points.phones);
  const value = Object.fromEntries(fields.map(([kind, key]) => [key, found.get(kind)?.number ?? null]));
  return keptPart('phones', value, view);
}

/** The lines of an address as one street, a line on each row. */
function streetOf({ line1, line2, line3 }: Partial<Address>): string | undefined {
  const lines = [line1, line2, line3].filter((line) => line !== undefined && line !== '');
  return lines.length > 0 ? lines.join('\n') : undefined;
}

function addressFields(parts: AddressParts, address: Partial<Address>): JsonObject {
  const values = [streetOf(address), address.city, address.region, address.postalCode, address.country];
  return Object.fromEntries(parts.map((part, index) => [part, values[index] ?? null]));
}

/** The address fields to send. Every kind the list leaves out is emptied. */
export function addressesSent(addresses: readonly Address[] | undefined, points: Points, view: View): Part {
  if (addresses === undefined) return { ok: true, value: {} };
  const kinds = Object.keys(points.addresses);
  const found = oneOfEach(addresses, kinds);
  if (found === undefined) return invalid('addresses', oneEach('address', kinds, points.noun));
  const fields = Object.entries(points.addresses).flatMap(([kind, parts]) =>
    Object.entries(addressFields(parts, found.get(kind) ?? {})),
  );
  return keptPart('addresses', Object.fromEntries(fields), view);
}
