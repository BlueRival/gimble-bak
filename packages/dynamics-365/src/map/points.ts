// How a record keeps phone numbers, email addresses and addresses: one column per kind, written from:
// reference/entities/account and contact, and
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/lead (telephone1 is the business phone,
// telephone2 the other or home phone, mobilephone, fax; address1_line1 to address1_country, and the same for address2)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { Address, EmailAddress, type JsonObject, PhoneNumber } from '@gimble/server';
import type { Row } from '../vendor/record.js';
import { entry, invalid, merged, type Part, text } from './record.js';

export type PhoneColumns = Readonly<Partial<Record<PhoneNumber['kind'], string>>>;
/** The prefix of the columns of each kind of address. */
export type AddressColumns = Readonly<Partial<Record<Address['kind'], string>>>;

/** The phone and address columns of one table, and the record it keeps them on, such as "a contact". */
export interface Points {
  readonly noun: string;
  readonly phones: PhoneColumns;
  readonly addresses: AddressColumns;
}

/** The parts of an address, with the end of the name of the column behind each. */
const parts = {
  line1: 'line1',
  line2: 'line2',
  line3: 'line3',
  city: 'city',
  region: 'stateorprovince',
  postalCode: 'postalcode',
  country: 'country',
} as const;

const partColumns = (prefix: string) => Object.entries(parts).map(([part, end]) => [part, `${prefix}_${end}`] as const);

/** The columns that hold email addresses, the primary one first. */
export const emailColumns = ['emailaddress1', 'emailaddress2', 'emailaddress3'] as const;
export const emailsUnified = Object.fromEntries(emailColumns.map((column) => [column, 'emails']));

/** The unified field behind each phone and address column. */
export const pointsUnified = ({ phones, addresses }: Points): Readonly<Record<string, string>> => ({
  ...Object.fromEntries(Object.values(phones).map((column) => [column, 'phones'])),
  ...Object.fromEntries(
    Object.values(addresses).flatMap((prefix) => partColumns(prefix).map(([, column]) => [column, 'addresses'])),
  ),
});

export const phonesOf = (record: Row, { phones }: Points): readonly PhoneNumber[] =>
  Object.entries(phones).flatMap(([kind, column]) => {
    const parsed = PhoneNumber.safeParse({ number: text(record, column), kind, primary: kind === 'work' });
    return parsed.success ? [parsed.data] : [];
  });

export const addressesOf = (record: Row, { addresses }: Points): readonly Address[] =>
  Object.entries(addresses).flatMap(([kind, prefix]) => {
    const held = partColumns(prefix).map(([part, column]) => entry(part, text(record, column)));
    const parsed = Address.safeParse(Object.assign({ kind }, ...held));
    return parsed.success && Object.keys(parsed.data).length > 1 ? [parsed.data] : [];
  });

export const emailsOf = (record: Row): readonly EmailAddress[] =>
  emailColumns.flatMap((column, index) => {
    const parsed = EmailAddress.safeParse({ address: text(record, column), kind: 'other', primary: index === 0 });
    return parsed.success ? [parsed.data] : [];
  });

/** The one item of each kind, or nothing when an item has another kind or shares its kind with another. */
function oneOfEach<T extends { readonly kind: string }>(items: readonly T[], kinds: readonly string[]) {
  const found = new Map(items.map((item) => [item.kind, item]));
  const fits = found.size === items.length && [...found.keys()].every((kind) => kinds.includes(kind));
  return fits ? found : undefined;
}

const oneEach = (thing: string, kinds: readonly string[], noun: string) =>
  `This CRM keeps one ${thing} of each of these kinds on ${noun}: ${kinds.join(', ')}. ` +
  'Give at most one of each, and no other kind.';

/** The phone columns to send. Every kind the list leaves out is emptied. */
export function phonesSent(phones: readonly PhoneNumber[] | undefined, points: Points): Part {
  if (phones === undefined) return { ok: true, value: {} };
  const kinds = Object.keys(points.phones);
  const found = oneOfEach(phones, kinds);
  if (found === undefined) return invalid('phones', oneEach('number', kinds, points.noun));
  const columns = Object.entries(points.phones).map(([kind, column]) => ({
    [column]: found.get(kind)?.number ?? null,
  }));
  return { ok: true, value: merged(columns) };
}

function addressSent(prefix: string, address: Partial<Address> | undefined): JsonObject {
  const values = new Map(Object.entries(address ?? {}));
  return Object.fromEntries(partColumns(prefix).map(([part, column]) => [column, values.get(part) ?? null]));
}

/** The address columns to send. Every kind the list leaves out is emptied. */
export function addressesSent(addresses: readonly Address[] | undefined, points: Points): Part {
  if (addresses === undefined) return { ok: true, value: {} };
  const kinds = Object.keys(points.addresses);
  const found = oneOfEach(addresses, kinds);
  if (found === undefined) return invalid('addresses', oneEach('address', kinds, points.noun));
  const sent = Object.entries(points.addresses).map(([kind, prefix]) => addressSent(prefix, found.get(kind)));
  return { ok: true, value: merged(sent) };
}

/** The email columns to send: the primary address first. A column with no address is emptied. */
export function emailsSent(emails: readonly EmailAddress[] | undefined): Part {
  if (emails === undefined) return { ok: true, value: {} };
  const most = emailColumns.length;
  if (emails.length > most) return invalid('emails', `This CRM keeps ${String(most)} email addresses on a record.`);
  const sorted = emails.toSorted((a, b) => Number(b.primary) - Number(a.primary));
  const columns = emailColumns.map((column, index) => ({ [column]: sorted[index]?.address ?? null }));
  return { ok: true, value: merged(columns) };
}
