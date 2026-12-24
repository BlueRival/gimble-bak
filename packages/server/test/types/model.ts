// Compiled, never run: it fails the type check when an inferred type changes.
import type { z } from 'zod';
import type {
  Contact,
  ContactCreate,
  CustomFieldValue,
  DealCreate,
  DealUpdate,
  Decimal,
  Page,
  RemoteId,
  Result,
} from '../../src/index.js';
import type { page } from '../../src/model/operations.js';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

// A caller passes plain strings.
export const newContact: z.input<typeof ContactCreate> = {
  firstName: 'Pat',
  emails: [{ address: 'pat@example.com', kind: 'work', primary: true }],
  customFields: { tier: { type: 'enum', value: 'gold' }, region: { type: 'clear' } },
};
export const newDeal: z.input<typeof DealCreate> = { name: 'Big', amount: { amount: '5000', currency: 'USD' } };
export const change: z.input<typeof DealUpdate> = { stageId: 's-2' };

// @ts-expect-error A new deal needs a name.
export const namelessDeal: z.input<typeof DealCreate> = {};

// @ts-expect-error An absent field is left out, not set to undefined.
export const undefinedField: z.input<typeof DealUpdate> = { name: undefined };

// The library returns branded values, and a plain string is not one.
// @ts-expect-error An id comes from the library.
export const plainId: RemoteId = 'r-1';

export function readsARecord(contact: Contact): Assert<Equal<typeof contact.companyId, RemoteId | undefined>> {
  // @ts-expect-error Records are read-only.
  contact.name = 'Other';
  // @ts-expect-error Lists in a record are read-only.
  contact.emails.push();
  return true;
}

export function readsAValue(value: CustomFieldValue): Decimal | string | undefined {
  return value.type === 'money' ? value.value.amount : undefined;
}

export function readsAResult(result: Result<Contact>): string {
  // @ts-expect-error The value is there only when the call worked.
  result.value;
  return result.ok ? result.value.name : result.error.message;
}

export type PageMatchesItsSchema = Assert<Equal<z.infer<ReturnType<typeof page<typeof Contact>>>, Page<Contact>>>;
