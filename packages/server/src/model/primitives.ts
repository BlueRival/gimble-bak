import { z } from 'zod';

function isCalendarDate(text: string): boolean {
  const milliseconds = Date.parse(`${text}T00:00:00Z`);
  // Date.parse may turn February 30 into March 2, so the date is compared after the trip.
  return !Number.isNaN(milliseconds) && new Date(milliseconds).toISOString().startsWith(text);
}

/** The id of a connector, such as the one a connector package declares in its manifest. */
export const ConnectorId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,39}$/)
  .brand<'ConnectorId'>();
export type ConnectorId = z.infer<typeof ConnectorId>;

/** The id of one setup. It is also the `state` of the sign-in redirect. */
export const SetupId = z.string().min(22).max(128).brand<'SetupId'>();
export type SetupId = z.infer<typeof SetupId>;

/** A random id, new at each sign-in. */
export const AuthorizationId = z.string().min(22).max(128).brand<'AuthorizationId'>();
export type AuthorizationId = z.infer<typeof AuthorizationId>;

/** An opaque value that holds a connection and its credentials. The application stores it as a secret. */
export const SavedConnection = z.string().min(1).brand<'SavedConnection'>();
export type SavedConnection = z.infer<typeof SavedConnection>;

/** An opaque value that holds an unfinished setup. The application stores it as a secret until setup ends. */
export const SavedSetup = z.string().min(1).brand<'SavedSetup'>();
export type SavedSetup = z.infer<typeof SavedSetup>;

/** The id of one watch. It is in the address that the CRM calls. */
export const WatchId = z.string().min(22).max(128).brand<'WatchId'>();
export type WatchId = z.infer<typeof WatchId>;

/** An opaque value that holds a watch and its secret. The application stores it as a secret, by the id of the watch. */
export const SavedWatch = z.string().min(1).brand<'SavedWatch'>();
export type SavedWatch = z.infer<typeof SavedWatch>;

/** The id of one customer account in a CRM. */
export const TenantId = z.string().min(1).max(256).brand<'TenantId'>();
export type TenantId = z.infer<typeof TenantId>;

/** The id of a record. It is opaque: do not parse it. */
export const RemoteId = z.string().min(1).max(256).brand<'RemoteId'>();
export type RemoteId = z.infer<typeof RemoteId>;

/** The key of a field in a field definition. */
export const FieldKey = z.string().min(1).max(256).brand<'FieldKey'>();
export type FieldKey = z.infer<typeof FieldKey>;

/** An ISO 4217 alphabetic code, such as USD. */
export const CurrencyCode = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .brand<'CurrencyCode'>();
export type CurrencyCode = z.infer<typeof CurrencyCode>;

/** An ISO 3166-1 alpha-2 code, such as US. */
export const CountryCode = z
  .string()
  .regex(/^[A-Z]{2}$/)
  .brand<'CountryCode'>();
export type CountryCode = z.infer<typeof CountryCode>;

/** A decimal number as a string, such as "-12.50". No exponent, plus sign or extra leading zeros. */
export const Decimal = z
  .string()
  .regex(/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/)
  .brand<'Decimal'>();
export type Decimal = z.infer<typeof Decimal>;

/** A calendar date with no time zone, such as "2026-12-13". */
export const LocalDate = z
  .string()
  .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  .refine(isCalendarDate, 'This date does not exist.')
  .brand<'LocalDate'>();
export type LocalDate = z.infer<typeof LocalDate>;

/** A moment in UTC, such as "2026-12-13T07:10:00Z", with up to three digits of milliseconds. */
export const Instant = z
  .string()
  .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,3})?Z$/)
  .refine((text) => isCalendarDate(text.slice(0, 10)), 'This date does not exist.')
  .brand<'Instant'>();
export type Instant = z.infer<typeof Instant>;

/** An amount of money. `currency` is absent only when the CRM gives none. */
export const Money = z.strictObject({ amount: Decimal, currency: CurrencyCode.exactOptional() }).readonly();
export type Money = z.infer<typeof Money>;

/** `archived` means hidden or deactivated in the CRM, but not deleted. */
export const RecordStatus = z.enum(['active', 'archived']);
export type RecordStatus = z.infer<typeof RecordStatus>;

/** The kinds of task due: a calendar date, or a moment. */
export const DueKind = z.enum(['date', 'instant']);
export type DueKind = z.infer<typeof DueKind>;
