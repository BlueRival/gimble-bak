// What a Salesforce response means, in Gimble's terms. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/errorcodes.htm (status codes, and the
// error body: a list of errorCode, message and fields)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/headers_api_usage.htm (Sforce-Limit-Info)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/intro_rest_compatible_editions.htm
// (API_DISABLED_FOR_ORG)
// https://developer.salesforce.com/docs/atlas.en-us.salesforce_app_limits_cheatsheet.meta/ (the Developer Limits and
// Allocations Quick Reference), page salesforce_app_limits_cheatsheet/salesforce_app_limits_platform_api.htm
// (REQUEST_LIMIT_EXCEEDED for the daily and the concurrent request limits)
// The token endpoint answers errors in the OAuth shape instead: error and error_description.
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_composite_composite_post.htm and
// resources_composite_allornone.htm (a composite call answers 200 even when it fails; each subrequest has its own
// status, and the ones rolled back for another's failure say PROCESSING_HALTED)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/
// resources_composite_sobjects_collections_create.htm
// (a collection answers 200 with one result per record: success, and errors with statusCode and message; the records
// rolled back for another's failure say ALL_OR_NONE_OPERATION_ROLLED_BACK)
import { type Classification, type Classifier, type HttpResponse, parseJson } from '@gimble/server/connector';
import { z } from 'zod';

const ApiError = z.looseObject({ errorCode: z.string(), message: z.string().optional() });
const OAuthError = z.looseObject({ error: z.string() });
const ErrorBody = z.union([z.array(ApiError).min(1), OAuthError]);
/** The vendor's code and message, leaving out an empty message. */
const vendorError = (code: string, message: string | undefined): Vendor => ({
  code,
  ...(message ? { message } : {}),
});

const SaveResult = z.looseObject({
  success: z.boolean(),
  errors: z.array(z.looseObject({ statusCode: z.string(), message: z.string().optional() })).default([]),
});
/**
 * The errors of one part of a composite call. A part's own errors answer with its status; a collection's records
 * answer 200 and carry their errors, which are refusals of the input, so those carry the status 400.
 */
const PartErrors = z
  .union([
    z.array(ApiError).transform((items) => ({
      errors: items.map((item) => vendorError(item.errorCode, item.message)),
      status: undefined,
    })),
    z.array(SaveResult).transform((records) => {
      const errors = records
        .flatMap((record) => record.errors)
        .map((item) => vendorError(item.statusCode, item.message));
      return { errors, status: errors.length > 0 ? 400 : undefined };
    }),
  ])
  .catch({ errors: [], status: undefined });
const Subresult = z.looseObject({ httpStatusCode: z.number(), body: PartErrors });
const CompositeBody = z.looseObject({ compositeResponse: z.array(Subresult) });
/** The codes of a part rolled back because another part failed. */
const rolledBack: ReadonlySet<string> = new Set(['PROCESSING_HALTED', 'ALL_OR_NONE_OPERATION_ROLLED_BACK']);
type Code = Extract<Classification, { kind: 'error' }>['error']['code'];

/** The vendor's code and message of an error answer. */
interface Vendor {
  readonly code?: string;
  readonly message?: string;
}

/** What the connector says for each kind of failure. */
export const messages = {
  401: 'The CRM refused the credentials. Ask the user to sign in again.',
  403: 'The user does not have permission for this. Ask an administrator of the CRM to grant it.',
  404: 'The CRM has no such record.',
  400: 'The CRM refused the input.',
  conflict: 'The record changed in the CRM since it was read. Read it again, then retry.',
  plan: 'This CRM account does not include API access.',
  limit: 'This CRM account has used up its API calls for now. Try again later.',
  redirect: 'The CRM answered with a redirect, which Gimble does not follow.',
  rejected: 'The CRM refused the request.',
  down: 'The CRM could not handle the request.',
} as const;

function vendorOf(response: HttpResponse): Vendor {
  const parsed = parseJson(response.bodyText, ErrorBody);
  if (!parsed.ok) return {};
  const body = parsed.value;
  if (!Array.isArray(body)) return { code: body.error };
  const [first] = body;
  return first === undefined ? {} : vendorError(first.errorCode, first.message);
}

function diagnostic({ code, message }: Vendor) {
  if (code === undefined) return {};
  return { message: message === undefined ? code : `${code}: ${message}` };
}

function error(code: Code, message: string, vendor: Vendor): Classification {
  return { kind: 'error', error: { code, message, retryable: false }, diagnostic: diagnostic(vendor) };
}

/** The request limit resets as the 24 hours roll on, or as long requests end, so waiting can help. */
const overLimit = (vendor: Vendor): Classification => ({
  kind: 'error',
  error: { code: 'quota_exhausted', message: messages.limit, retryable: true },
  diagnostic: diagnostic(vendor),
});

/** The daily usage in `Sforce-Limit-Info`, such as `api-usage=10018/100000; api-bursts=1/750`. */
function quota(response: HttpResponse) {
  const usage = /api-usage=(\d+)\/(\d+)/.exec(response.headers['sforce-limit-info'] ?? '');
  if (usage === null) return {};
  const used = Number(usage[1]);
  const limit = Number(usage[2]);
  return { quota: { rule: 'daily_quota' as const, remaining: Math.max(limit - used, 0), limit } };
}

function forbidden(vendor: Vendor): Classification {
  if (vendor.code === 'REQUEST_LIMIT_EXCEEDED') return overLimit(vendor);
  if (vendor.code === 'API_DISABLED_FOR_ORG') return error('plan_restricted', messages.plan, vendor);
  return error('permission_denied', messages[403], vendor);
}

const simple: Readonly<Record<number, readonly [Code, string]>> = {
  400: ['validation_failed', messages[400]],
  401: ['auth_required', messages[401]],
  404: ['not_found', messages[404]],
  409: ['conflict', messages.conflict],
  410: ['not_found', messages[404]],
  412: ['conflict', messages.conflict],
};

function failed(status: number, vendor: Vendor): Classification {
  if (status === 403) return forbidden(vendor);
  if (status === 400 && vendor.code === 'invalid_grant') return error('auth_required', messages[401], vendor);
  if (status === 503) return { kind: 'retry', reason: 'unavailable', diagnostic: diagnostic(vendor) };
  if (status >= 500) return error('unavailable', messages.down, vendor);
  const [code, message] = simple[status] ?? ['rejected', messages.rejected];
  return error(code, message, vendor);
}

/** A failure of one part of a composite call: its status and the vendor's code and message. */
interface PartFailure {
  readonly status: number;
  readonly vendor: Vendor;
}

function partFailures({ httpStatusCode, body }: z.infer<typeof Subresult>): readonly PartFailure[] {
  const status = body.status ?? httpStatusCode;
  if (status < 400) return [];
  if (body.errors.length === 0) return [{ status, vendor: {} }];
  return body.errors.map((vendor) => ({ status, vendor }));
}

/** The failure of a composite call that answered 200: the part that failed, not the parts rolled back after it. */
function compositeFailure(response: HttpResponse): PartFailure | undefined {
  if (!response.bodyText.includes('"compositeResponse"')) return undefined;
  const parsed = parseJson(response.bodyText, CompositeBody);
  if (!parsed.ok) return undefined;
  const failures = parsed.value.compositeResponse.flatMap(partFailures);
  return failures.find(({ vendor: { code } }) => !rolledBack.has(code ?? '')) ?? failures[0];
}

function succeeded(response: HttpResponse): Classification {
  const part = compositeFailure(response);
  if (part !== undefined) return failed(part.status, part.vendor);
  return { kind: 'ok', ...quota(response) };
}

export const classify: Classifier = (response) => {
  const { status } = response;
  if (status >= 200 && status < 300) return succeeded(response);
  if (status >= 300 && status < 400) return error('response_invalid', messages.redirect, {});
  return failed(status, vendorOf(response));
};
