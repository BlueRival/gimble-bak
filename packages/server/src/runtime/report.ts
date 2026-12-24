import { ClassifiedError, type Failure, type Outcome } from '../contract/outcome.js';
import type { DiagnosticEvent, LogFields } from '../contract/services.js';
import type { CrmError, ErrorCode } from '../model/errors.js';
import type { Result } from '../model/result.js';
import { bounded } from './bounded.js';
import type { Environment } from './environment.js';

/** Where a failure happened, for the operator. */
export interface Origin {
  readonly connectorId: string;
  readonly version: string;
  /** The id the application gave the connection. */
  readonly connectionId?: string;
}

/** Where the connector is asked for something. */
export interface Site {
  readonly env: Environment;
  readonly origin: Origin;
  readonly operation: string;
}

const hookTimeoutMs = 5000;

/** The level of each code that is not a warning. A bug is an error; an everyday answer only helps when debugging. */
const levels: Partial<Record<ErrorCode, 'debug' | 'error'>> = {
  internal: 'error',
  response_invalid: 'error',
  validation_failed: 'debug',
  unsupported: 'debug',
  not_found: 'debug',
  aborted: 'debug',
};

/** Runs a hook of the operator. Whatever it does, the call that led to it goes on. */
export async function runHook(
  { clock, logger }: Environment,
  hook: string,
  run: () => void | Promise<void>,
): Promise<void> {
  try {
    const ended = await bounded(clock, { timeoutMs: hookTimeoutMs }, async () => run());
    if (ended.kind !== 'done') logger.warn('hook_timed_out', { hook });
  } catch {
    logger.warn('hook_failed', { hook });
  }
}

function logFields({ vendorMessage: _private, ...event }: DiagnosticEvent): LogFields {
  return { ...event };
}

/** Tells the operator about a failure, and returns the half the application may see, with its reference. */
export async function report(
  { env, origin, operation }: Site,
  failure: Failure,
  vendorStatus?: number,
): Promise<ClassifiedError & { readonly reference: string }> {
  // The schema drops everything a connector put on the error that is not part of it.
  const { reference: reported, ...error } = ClassifiedError.parse(failure.error);
  if (reported !== undefined) return { ...error, reference: reported };
  const reference = env.random.id();
  const { code, message } = failure.diagnostic ?? {};
  const event: DiagnosticEvent = {
    reference,
    ...origin,
    operation,
    errorCode: error.code,
    ...(vendorStatus === undefined ? {} : { vendorStatus }),
    ...(code === undefined ? {} : { vendorCode: code }),
    ...(message === undefined ? {} : { vendorMessage: message }),
  };
  env.logger[levels[error.code] ?? 'warn']('call_failed', logFields(event));
  await runHook(env, 'onDiagnostic', () => env.hooks.onDiagnostic?.(event));
  return { ...error, reference };
}

/** The error the application gets for a failure. */
export async function finishFailure(
  site: Site,
  failure: Failure,
): Promise<{ readonly ok: false; readonly error: CrmError }> {
  const { origin, operation } = site;
  const error: CrmError = {
    ...(await report(site, failure)),
    operation,
    ...(origin.connectionId === undefined ? {} : { connectionId: origin.connectionId }),
  };
  return { ok: false, error };
}

/** Turns the outcome of a call into the result the application gets. */
export async function finish<T>(site: Site, outcome: Outcome<T>): Promise<Result<T>> {
  return outcome.ok ? outcome : finishFailure(site, outcome);
}
