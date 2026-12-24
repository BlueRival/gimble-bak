import { z } from 'zod';
import { CustomFields } from './fields.js';
import { ObjectType } from './operations.js';
import { CountryCode, Instant, RemoteId } from './primitives.js';

/** The fields that every record carries on read. */
export const recordMeta = {
  id: RemoteId,
  /** An opaque value that changes when the record does. Present only when the CRM has one. */
  version: z.string().min(1).exactOptional(),
  createdAt: Instant.exactOptional(),
  updatedAt: Instant.exactOptional(),
  customFields: CustomFields,
};

function atMostOnePrimary(entries: readonly { readonly primary: boolean }[]): boolean {
  return entries.filter((entry) => entry.primary).length <= 1;
}
const onePrimaryMessage = 'Mark at most one entry as primary.';

export const EmailAddress = z
  .strictObject({
    /** As the CRM stores it. */
    address: z.string().min(3).max(320),
    kind: z.enum(['work', 'personal', 'other']),
    primary: z.boolean(),
  })
  .readonly();
export type EmailAddress = z.infer<typeof EmailAddress>;

export const EmailAddresses = z.array(EmailAddress).readonly().refine(atMostOnePrimary, onePrimaryMessage);
export type EmailAddresses = z.infer<typeof EmailAddresses>;

export const PhoneNumber = z
  .strictObject({
    /** As the CRM stores it. */
    number: z.string().min(1).max(64),
    kind: z.enum(['work', 'mobile', 'home', 'fax', 'other']),
    primary: z.boolean(),
  })
  .readonly();
export type PhoneNumber = z.infer<typeof PhoneNumber>;

export const PhoneNumbers = z.array(PhoneNumber).readonly().refine(atMostOnePrimary, onePrimaryMessage);
export type PhoneNumbers = z.infer<typeof PhoneNumbers>;

export const Address = z
  .strictObject({
    kind: z.enum(['billing', 'shipping', 'mailing', 'other']),
    line1: z.string().exactOptional(),
    line2: z.string().exactOptional(),
    line3: z.string().exactOptional(),
    city: z.string().exactOptional(),
    /** A state, province or county. */
    region: z.string().exactOptional(),
    postalCode: z.string().exactOptional(),
    /** As the CRM gives it. */
    country: z.string().exactOptional(),
    /** Present when the CRM gives a code or the country name maps to one without doubt. */
    countryCode: CountryCode.exactOptional(),
  })
  .readonly();
export type Address = z.infer<typeof Address>;

/** A pointer to another record. */
export const RecordRef = z.strictObject({ objectType: ObjectType, id: RemoteId }).readonly();
export type RecordRef = z.infer<typeof RecordRef>;

const versionCheck = {
  /** The `version` of the record as last read. The write is refused when the record changed since. */
  expectedVersion: z.string().min(1).exactOptional(),
};

export const DeleteOptions = z.strictObject(versionCheck).readonly();
export type DeleteOptions = z.infer<typeof DeleteOptions>;

export const UpdateOptions = z
  .strictObject({
    ...versionCheck,
    /** The names of optional fields to empty. */
    clear: z.array(z.string().min(1)).readonly().exactOptional(),
  })
  .readonly();
export type UpdateOptions = z.infer<typeof UpdateOptions>;
