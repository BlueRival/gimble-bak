// What a HubSpot response means, in Gimble's terms.
// Written from:
// - https://developers.hubspot.com/docs/api-reference/error-handling (status codes, error body, 423, 477, 5xx)
// - https://developers.hubspot.com/docs/developer-tooling/platform/usage-guidelines (429 body, policyName, headers)
import type { Issue } from '@gimble/server';
import { type Classification, type Classifier, type HttpResponse, parseJson } from '@gimble/server/connector';
import { z } from 'zod';

/** The error body. The docs say every field should be treated as optional. */
const ErrorBody = z.looseObject({
  message: z.string().optional(),
  category: z.string().optional(),
  policyName: z.string().optional(),
  errors: z
    .array(z.looseObject({ context: z.looseObject({ propertyName: z.array(z.string()).optional() }).optional() }))
    .optional(),
});
type ErrorBody = z.infer<typeof ErrorBody>;

const LOCK_MS = 2000;
const passingFaults = new Set([500, 502, 503, 504, 521, 523, 524]);

/** What the connector says for each kind of failure. */
export const messages = {
  401: 'The CRM refused the credentials. Ask the user to sign in again.',
  403: 'The granted access does not allow this. Ask the user to grant the missing permission.',
  404: 'The CRM has no such record.',
  400: 'The CRM refused the input. The issues name the fields it refused.',
  daily: 'The daily request limit of this CRM account is used up. Try again after it resets.',
  moving: 'The CRM account is being moved to another data center. Try again later.',
  redirect: 'The CRM answered with a redirect, which Gimble does not follow.',
  rejected: 'The CRM refused the request.',
  down: 'The CRM could not handle the request.',
  value: 'The CRM refused this value.',
} as const;

function body(response: HttpResponse): ErrorBody {
  const parsed = parseJson(response.bodyText, ErrorBody);
  return parsed.ok ? parsed.value : {};
}

/** Retry-After in seconds, as the docs give it for 477, turned into milliseconds. */
function retryAfterMs(response: HttpResponse): number | undefined {
  const seconds = Number(response.headers['retry-after']);
  return Number.isInteger(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

function diagnostic(vendor: ErrorBody) {
  return {
    ...(vendor.category === undefined ? {} : { code: vendor.category }),
    ...(vendor.message === undefined ? {} : { message: vendor.message }),
  };
}

function issues(vendor: ErrorBody): Issue[] {
  const names = (vendor.errors ?? []).flatMap((entry) => entry.context?.propertyName ?? []);
  return names.map((path) => ({ path, message: messages.value }));
}

function quota(response: HttpResponse) {
  const remaining = Number(response.headers['x-hubspot-ratelimit-remaining']);
  const limit = Number(response.headers['x-hubspot-ratelimit-max']);
  if (response.headers['x-hubspot-ratelimit-remaining'] === undefined || !Number.isFinite(remaining)) return {};
  return { quota: { rule: 'rate' as const, remaining, ...(Number.isFinite(limit) ? { limit } : {}) } };
}

function error(code: Extract<Classification, { kind: 'error' }>['error']['code'], message: string, vendor: ErrorBody) {
  return { kind: 'error' as const, error: { code, message, retryable: false }, diagnostic: diagnostic(vendor) };
}

function tooMany(response: HttpResponse, vendor: ErrorBody): Classification {
  if (vendor.policyName === 'DAILY') {
    const daily = error('quota_exhausted', messages.daily, vendor);
    return { ...daily, error: { ...daily.error, retryable: true } };
  }
  const afterMs = retryAfterMs(response);
  return {
    kind: 'retry',
    reason: 'rate_limited',
    ...(afterMs === undefined ? {} : { afterMs }),
    diagnostic: diagnostic(vendor),
  };
}

function moving(response: HttpResponse, vendor: ErrorBody): Classification {
  const afterMs = retryAfterMs(response);
  const failed = error('unavailable', messages.moving, vendor);
  return {
    ...failed,
    error: { ...failed.error, retryable: true, ...(afterMs === undefined ? {} : { retryAfterMs: afterMs }) },
  };
}

function refused(status: number, vendor: ErrorBody): Classification {
  if (status === 401) return error('auth_required', messages[401], vendor);
  if (status === 403) return error('permission_denied', messages[403], vendor);
  if (status === 404) return error('not_found', messages[404], vendor);
  if (status === 400) {
    const failed = error('validation_failed', messages[400], vendor);
    const found = issues(vendor);
    return found.length === 0 ? failed : { ...failed, error: { ...failed.error, issues: found } };
  }
  return error('rejected', messages.rejected, vendor);
}

function failed(response: HttpResponse): Classification {
  const { status } = response;
  const vendor = body(response);
  if (status === 429) return tooMany(response, vendor);
  if (status === 423) return { kind: 'retry', reason: 'unavailable', afterMs: LOCK_MS, diagnostic: diagnostic(vendor) };
  if (status === 477) return moving(response, vendor);
  if (passingFaults.has(status)) return { kind: 'retry', reason: 'unavailable', diagnostic: diagnostic(vendor) };
  if (status >= 500) return error('unavailable', messages.down, vendor);
  return refused(status, vendor);
}

export const classify: Classifier = (response) => {
  const { status } = response;
  if (status >= 200 && status < 300) return { kind: 'ok', ...quota(response) };
  if (status >= 300 && status < 400) return error('response_invalid', messages.redirect, {});
  return failed(response);
};
