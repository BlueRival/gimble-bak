import type { ErrorCode } from '../model/errors.js';

export interface Clock {
  /** Milliseconds since 1970 in UTC. */
  now: () => number;
  /** Resolves after `ms`, or at once when `signal` aborts. It never rejects. */
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export type LogFields = Readonly<Record<string, string | number | boolean>>;

/** Receives events with stable snake_case names. It never receives credentials. */
export interface Logger {
  debug: (event: string, fields: LogFields) => void;
  info: (event: string, fields: LogFields) => void;
  warn: (event: string, fields: LogFields) => void;
  error: (event: string, fields: LogFields) => void;
}

/** One attempt of one request to the CRM. */
export interface RequestEvent {
  readonly connectorId: string;
  readonly connectionId?: string;
  readonly operation: string;
  /** Absent when no response arrived. */
  readonly status?: number;
  /** The first attempt is 1. */
  readonly attempt: number;
  readonly durationMs: number;
}

/** One failure, with what the CRM said about it. `vendorMessage` can hold customer data. */
export interface DiagnosticEvent {
  /** The `reference` of the error the application got. */
  readonly reference: string;
  readonly connectorId: string;
  readonly version: string;
  readonly connectionId?: string;
  readonly operation: string;
  readonly errorCode: ErrorCode;
  readonly vendorStatus?: number;
  readonly vendorCode?: string;
  readonly vendorMessage?: string;
}

/** Functions the operator passes in. A hook that fails or is slow never fails a call. */
export interface Hooks {
  onRequest?: (event: RequestEvent) => void | Promise<void>;
  onDiagnostic?: (event: DiagnosticEvent) => void | Promise<void>;
}

/** One limit to respect. Requests with the same `key` count together. */
export type Limit =
  | { readonly key: string; readonly kind: 'rate'; readonly limit: number; readonly windowMs: number }
  | { readonly key: string; readonly kind: 'concurrency'; readonly limit: number };

/** Holds requests back so that they stay within the limits of the CRM. */
export interface Limiter {
  /**
   * Waits until every limit has room, takes a place in each, and returns the function that gives the concurrency
   * places back. When `signal` aborts first it takes nothing and returns undefined.
   */
  acquire: (limits: readonly Limit[], signal: AbortSignal) => Promise<(() => void) | undefined>;
}
