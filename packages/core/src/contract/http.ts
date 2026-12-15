import type { z } from 'zod';
import type { QuotaReading } from '../model/connection.js';
import type { ErrorCode } from '../model/errors.js';
import type { JsonValue } from './json.js';
import type { ClassifiedError, Outcome, VendorDiagnostic } from './outcome.js';

export type HttpBody =
  | { readonly kind: 'json'; readonly value: JsonValue }
  | { readonly kind: 'form'; readonly value: Readonly<Record<string, string>> }
  | { readonly kind: 'text'; readonly value: string; readonly contentType: string };

export interface HttpRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** An absolute https URL. Its host must match `allowedHosts` of the manifest. */
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: HttpBody;
  /** Such as "deal.list". Used in logs, hooks and limits. */
  readonly operation: string;
  /** True for reads, and for writes with an idempotency key that the vendor honors. */
  readonly retrySafe: boolean;
  readonly auth: 'grant' | 'none' | { readonly kind: 'basic'; readonly user: string; readonly password: string };
  readonly timeoutMs?: number;
}

export interface HttpResponse {
  readonly status: number;
  /** Names are in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  readonly bodyText: string;
}

/** What a response means. `auth_required` on a request with the grant makes Trailboss refresh it and try once more. */
export type Classification =
  | { readonly kind: 'ok'; readonly quota?: QuotaReading }
  | {
      readonly kind: 'retry';
      /** The delay the vendor asked for. */
      readonly afterMs?: number;
      readonly reason: ErrorCode;
      readonly quota?: QuotaReading;
      readonly diagnostic?: VendorDiagnostic;
    }
  | { readonly kind: 'error'; readonly error: ClassifiedError; readonly diagnostic?: VendorDiagnostic };

export type Classifier = (response: HttpResponse) => Classification;

export interface HttpClient {
  /** Sends a request and passes the JSON body of the response through `schema`. */
  json: <T>(
    request: HttpRequest,
    schema: z.ZodType<T>,
    classify: Classifier,
  ) => Promise<Outcome<{ readonly value: T; readonly response: HttpResponse }>>;
  /** Sends a request and returns the response as it is, for example one without a body. */
  text: (request: HttpRequest, classify: Classifier) => Promise<Outcome<HttpResponse>>;
}
