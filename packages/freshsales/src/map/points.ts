// How a contact and an account keep phone numbers and their one address, written from these sections of
// https://developers.freshworks.com/crm/api/:
// #contacts (work_number, mobile_number; address, city, state, zipcode, country)
// #accounts (phone; the same parts of an address)
import { Address, PhoneNumber } from '@gimble/server';
import type { Row } from '../vendor/record.js';
import { entry, invalid, type Part, text } from './record.js';

/** The field that holds the one number of each kind. The `work` number is the primary one. */
export type PhoneFields = Readonly<Partial<Record<PhoneNumber['kind'], string>>>;

const parts = ['address', 'city', 'state', 'zipcode', 'country'] as const;

/** The unified field behind each part of the address. */
export const addressUnified = Object.fromEntries(parts.map((key) => [key, 'addresses']));

export function phonesOf(record: Row, fields: PhoneFields): readonly PhoneNumber[] {
  return Object.entries(fields).flatMap(([kind, key]) => {
    const parsed = PhoneNumber.safeParse({ number: text(record, key), kind, primary: kind === 'work' });
    return parsed.success ? [parsed.data] : [];
  });
}

/** The phone fields to send. Every kind the list leaves out is emptied. */
export function phonesSent(phones: readonly PhoneNumber[] | undefined, fields: PhoneFields): Part {
  if (phones === undefined) return { ok: true, value: {} };
  const kinds = Object.keys(fields);
  const found = new Map<string, string>(phones.map(({ kind, number }) => [kind, number]));
  if (found.size < phones.length || [...found.keys()].some((kind) => !kinds.includes(kind))) {
    const message = `This CRM keeps one number of each of these kinds: ${kinds.join(', ')}. Give no other kind.`;
    return invalid('phones', message);
  }
  const value = Object.fromEntries(Object.entries(fields).map(([kind, key]) => [key, found.get(kind) ?? null]));
  return { ok: true, value };
}

/** The address of a record, or none when it holds nothing. */
export function addressesOf(record: Row, kind: Address['kind']): readonly Address[] {
  const lines = (text(record, 'address') ?? '').split('\n').map((line) => line.trim());
  const [line1, line2, ...rest] = lines.filter((line) => line !== '');
  const address = {
    ...entry('line1', line1),
    ...entry('line2', line2),
    ...entry('line3', rest.length > 0 ? rest.join(' ') : undefined),
    ...entry('city', text(record, 'city')),
    ...entry('region', text(record, 'state')),
    ...entry('postalCode', text(record, 'zipcode')),
    ...entry('country', text(record, 'country')),
  };
  return Object.keys(address).length > 0 ? [Address.parse({ kind, ...address })] : [];
}

/** The parts of the address to send. A part it leaves out is emptied, and no address empties them all. */
export function addressesSent(addresses: readonly Address[] | undefined, kind: Address['kind']): Part {
  if (addresses === undefined) return { ok: true, value: {} };
  const [first, ...rest] = addresses;
  if (rest.length > 0 || (first !== undefined && first.kind !== kind)) {
    return invalid('addresses', `This CRM keeps one address on a record, of the kind ${kind}. Give at most that one.`);
  }
  const { line1, line2, line3, city, region, postalCode, country } = first ?? {};
  const street = [line1, line2, line3].filter((line) => line !== undefined && line !== '').join('\n');
  const values = [street === '' ? undefined : street, city, region, postalCode, country];
  return { ok: true, value: Object.fromEntries(parts.map((key, index) => [key, values[index] ?? null])) };
}
