// Early preview of the Gimble interfaces. Every name and shape here may change before 0.1.0.

/** Why a call failed. */
export interface GimbleError {
  readonly code: string;
  readonly message: string;
}

/** Expected outcomes are returned, not thrown. Check `ok` before reading `value` or `error`. */
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: GimbleError };

/** An amount as a decimal string, with its ISO 4217 currency code when the CRM gives one. */
export interface Money {
  readonly amount: string;
  readonly currency?: string;
}

export interface EmailAddress {
  readonly address: string;
  readonly kind: 'work' | 'personal' | 'other';
  readonly primary: boolean;
}

export interface PhoneNumber {
  readonly number: string;
  readonly kind: 'work' | 'mobile' | 'home' | 'fax' | 'other';
  readonly primary: boolean;
}

/** Fields that every record has. Times are UTC strings such as `2026-01-31T09:30:00Z`. */
export interface CrmRecord {
  readonly id: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface Company extends CrmRecord {
  readonly name: string;
  readonly domain?: string;
  readonly phones: readonly PhoneNumber[];
}

export interface Contact extends CrmRecord {
  readonly name: string;
  readonly firstName?: string;
  readonly lastName?: string;
  readonly emails: readonly EmailAddress[];
  readonly phones: readonly PhoneNumber[];
  readonly companyId?: string;
}

export interface Deal extends CrmRecord {
  readonly name: string;
  readonly amount?: Money;
  readonly companyId?: string;
}

/** One page of records. `nextCursor` is absent on the last page. */
export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;
}

export interface ListOptions {
  readonly cursor?: string;
  readonly pageSize?: number;
  /** A UTC time. The result includes every record changed at or after it. */
  readonly modifiedSince?: string;
}

/** Read operations for one type of record. */
export interface RecordReader<T extends CrmRecord> {
  list(options?: ListOptions): Promise<Result<Page<T>>>;
  get(id: string): Promise<Result<T>>;
}

/** One linked CRM account, with the same shape whichever CRM is behind it. */
export interface Connection {
  readonly companies: RecordReader<Company>;
  readonly contacts: RecordReader<Contact>;
  readonly deals: RecordReader<Deal>;
}
