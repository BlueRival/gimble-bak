// What a Pipedrive response means, in Gimble's terms. Written from:
// https://pipedrive.readme.io/docs/core-api-concepts-http-status-codes (status codes and what each means)
// https://pipedrive.readme.io/docs/core-api-concepts-rate-limiting (429, the HTML 403, the rate limit headers)
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (the error body: success, error, error_info)
import { type Classification, type Classifier, type HttpResponse, parseJson } from '@gimble/server/connector';
import { z } from 'zod';

const ErrorBody = z.looseObject({ error: z.string().optional(), error_info: z.string().optional() });
type ErrorBody = z.infer<typeof ErrorBody>;
type Code = Extract<Classification, { kind: 'error' }>['error']['code'];

/** The text of the status code table for a 403 caused by an entity limit. */
const entityLimit = /reached a limit for an entity/i;

/** What the connector says for each kind of failure. */
export const messages = {
  401: 'The CRM refused the credentials. Ask the user to sign in again.',
  403: 'The granted access does not allow this. Ask the user to grant the missing permission.',
  404: 'The CRM has no such record.',
  400: 'The CRM refused the input.',
  plan: 'The plan of this CRM account does not allow this, or the account is not paid.',
  limit: 'The CRM account has reached its limit for this kind of record.',
  daily: 'The daily request budget of this CRM account is used up. Try again after it resets.',
  redirect: 'The CRM answered with a redirect, which Gimble does not follow.',
  rejected: 'The CRM refused the request.',
  down: 'The CRM could not handle the request.',
} as const;

function body(response: HttpResponse): ErrorBody {
  const parsed = parseJson(response.bodyText, ErrorBody);
  return parsed.ok ? parsed.value : {};
}

const diagnostic = (vendor: ErrorBody) => (vendor.error === undefined ? {} : { message: vendor.error });

function error(code: Code, message: string, vendor: ErrorBody): Classification {
  return { kind: 'error', error: { code, message, retryable: false }, diagnostic: diagnostic(vendor) };
}

const remaining = (response: HttpResponse) => Number(response.headers['x-ratelimit-remaining'] ?? Number.NaN);

function quota(response: HttpResponse) {
  const left = remaining(response);
  const limit = Number(response.headers['x-ratelimit-limit']);
  if (!Number.isFinite(left)) return {};
  return { quota: { rule: 'rate' as const, remaining: left, ...(Number.isFinite(limit) ? { limit } : {}) } };
}

/** The wait a refusal asks for, in seconds in `retry-after`. */
function delayOf({ headers }: HttpResponse) {
  const seconds = Number(headers['retry-after'] ?? Number.NaN);
  return Number.isFinite(seconds) && seconds >= 0 ? { afterMs: seconds * 1000 } : {};
}

/** A write to a deleted record, such as "Deal is already deleted" and "Cannot update a deleted deal.". */
const deleted = /already deleted|update a deleted/i;

/** A 429 with requests left in the burst window can only be the daily budget. */
function tooMany(response: HttpResponse, vendor: ErrorBody): Classification {
  if (remaining(response) > 0) {
    const daily = error('quota_exhausted', messages.daily, vendor);
    return daily.kind === 'error' ? { ...daily, error: { ...daily.error, retryable: true } } : daily;
  }
  return { kind: 'retry', reason: 'rate_limited', ...delayOf(response), diagnostic: diagnostic(vendor) };
}

function forbidden(response: HttpResponse, vendor: ErrorBody): Classification {
  // Repeated 429s from API tokens are answered with an HTML page and status 403.
  if ((response.headers['content-type'] ?? '').includes('html')) return { kind: 'retry', reason: 'rate_limited' };
  if (entityLimit.test(vendor.error ?? '')) return error('rejected', messages.limit, vendor);
  return error('permission_denied', messages[403], vendor);
}

const simple: Readonly<Record<number, readonly [Code, string]>> = {
  400: ['validation_failed', messages[400]],
  401: ['auth_required', messages[401]],
  402: ['plan_restricted', messages.plan],
  404: ['not_found', messages[404]],
  410: ['not_found', messages[404]],
  415: ['plan_restricted', messages.plan],
};

function refused(status: number, vendor: ErrorBody): Classification {
  const gone = status === 400 && deleted.test(vendor.error ?? '');
  const [code, message] = simple[gone ? 404 : status] ?? ['rejected', messages.rejected];
  return error(code, message, vendor);
}

function failed(response: HttpResponse): Classification {
  const { status } = response;
  const vendor = body(response);
  if (status === 429) return tooMany(response, vendor);
  if (status === 403) return forbidden(response, vendor);
  if (status === 503) return { kind: 'retry', reason: 'unavailable', diagnostic: diagnostic(vendor) };
  if (status >= 500) return error('unavailable', messages.down, vendor);
  return refused(status, vendor);
}

export const classify: Classifier = (response) => {
  const { status } = response;
  if (status >= 200 && status < 300) return { kind: 'ok', ...quota(response) };
  if (status >= 300 && status < 400) return error('response_invalid', messages.redirect, {});
  return failed(response);
};
