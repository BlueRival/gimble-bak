import { z } from 'zod';
import { errorDetails } from '../model/errors.js';

/** The half of an error that the application sees. It is written in Trailboss's terms only. */
export const ClassifiedError = z
  .object({
    ...errorDetails,
    /** Set by Trailboss on an error it has already reported to the operator. A connector leaves it out. */
    reference: z.string().min(1).exactOptional(),
  })
  .readonly();
export type ClassifiedError = z.infer<typeof ClassifiedError>;

/** The half of an error that only the operator sees. */
export interface VendorDiagnostic {
  readonly code?: string;
  readonly message?: string;
}

export interface Failure {
  readonly ok: false;
  readonly error: ClassifiedError;
  readonly diagnostic?: VendorDiagnostic;
}

/** What a connector function returns. Trailboss turns it into the `Result` the application gets. */
export type Outcome<T> = { readonly ok: true; readonly value: T } | Failure;

/** Builds a failed outcome that is not worth trying again, unless `details` says so. */
export function fail(
  code: ClassifiedError['code'],
  message: string,
  details: Partial<Omit<ClassifiedError, 'code' | 'message'>> = {},
): Failure {
  return { ok: false, error: { code, message, retryable: false, ...details } };
}
