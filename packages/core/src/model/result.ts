import type { CrmError } from './errors.js';

/** The outcome of a call. Check `ok` before you read `value` or `error`. */
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: CrmError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function err(error: CrmError): Result<never> {
  return { ok: false, error };
}
