// What a Zoho CRM response means, in Gimble's terms. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/status-codes.html (status codes)
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (the error body, and one per record in data)
// https://www.zoho.com/crm/developer/docs/api/v8/update-records.html (412 ALREADY_MODIFIED)
// https://www.zoho.com/crm/developer/docs/api/v8/api-limits.html (X-API-CREDITS-REMAINING)
// https://www.zoho.com/crm/developer/docs/api/v8/token-validity.html (the "Access Denied" answer to too many tokens)
import { type Classification, type Classifier, type HttpResponse, parseJson } from '@gimble/server/connector';
import { z } from 'zod';

const Failure = z.looseObject({ code: z.string().optional(), message: z.string().optional() });
type Failure = z.infer<typeof Failure>;
const ErrorBody = z.union([z.looseObject({ data: z.tuple([Failure]) }), Failure]);
const TokenError = z.looseObject({ error: z.string() });
type Code = Extract<Classification, { kind: 'error' }>['error']['code'];

/** What the connector says for each kind of failure. */
export const messages = {
  auth: 'The CRM refused the credentials. Ask the user to sign in again.',
  permission: 'The granted access does not allow this. Ask the user to grant the missing permission.',
  missing: 'The CRM has no such record.',
  input: 'The CRM refused the input.',
  duplicate: 'The CRM already has a record with this value.',
  conflict: 'The record changed in the CRM in the meantime. Read it again.',
  redirect: 'The CRM answered with a redirect, which Gimble does not follow.',
  rejected: 'The CRM refused the request.',
  down: 'The CRM could not handle the request.',
} as const;

type Meaning = readonly [Code, string];
const input: Meaning = ['validation_failed', messages.input];
const permission: Meaning = ['permission_denied', messages.permission];
const conflict: Meaning = ['conflict', messages.conflict];

const byCode = new Map<string, Meaning>([
  ['INVALID_DATA', input],
  ['MANDATORY_NOT_FOUND', input],
  ['REQUIRED_PARAM_MISSING', input],
  ['DUPLICATE_DATA', ['duplicate', messages.duplicate]],
  ['ID_ALREADY_CONVERTED', conflict],
  ['ALREADY_MODIFIED', conflict],
  ['NO_PERMISSION', permission],
  ['OAUTH_SCOPE_MISMATCH', permission],
  ['AUTHORIZATION_FAILED', permission],
]);

const byStatus = new Map<number, Meaning>([
  [401, ['auth_required', messages.auth]],
  [403, permission],
  [404, ['not_found', messages.missing]],
  [412, conflict],
]);

function failureOf(response: HttpResponse): Failure {
  const parsed = parseJson(response.bodyText, ErrorBody);
  if (!parsed.ok) return {};
  const inner = z.tuple([Failure]).safeParse(parsed.value.data);
  return inner.success ? inner.data[0] : (Failure.safeParse(parsed.value).data ?? {});
}

function diagnosticOf({ code, message }: Failure) {
  return { ...(code === undefined ? {} : { code }), ...(message === undefined ? {} : { message }) };
}

const refused = ([code, message]: Meaning, vendor: Failure): Classification => ({
  kind: 'error',
  error: { code, message, retryable: false },
  diagnostic: diagnosticOf(vendor),
});

/** The credits left today, which the vendor names only once half of them are used. */
function quota(response: HttpResponse) {
  const left = Number(response.headers['x-api-credits-remaining'] ?? Number.NaN);
  return Number.isFinite(left) ? { quota: { rule: 'daily_quota' as const, remaining: left } } : {};
}

function failed(response: HttpResponse): Classification {
  const { status } = response;
  const vendor = failureOf(response);
  // The docs give the daily budget and the concurrency limit the same 429, so both are tried again.
  if (status === 429) return { kind: 'retry', reason: 'rate_limited', diagnostic: diagnosticOf(vendor) };
  if (status >= 500) return refused(['unavailable', messages.down], vendor);
  return refused(byCode.get(vendor.code ?? '') ?? byStatus.get(status) ?? ['rejected', messages.rejected], vendor);
}

export const classify: Classifier = (response) => {
  const { status } = response;
  if (status >= 200 && status < 300) return { kind: 'ok', ...quota(response) };
  if (status >= 300 && status < 400) return refused(['response_invalid', messages.redirect], {});
  return failed(response);
};

/** The meaning of an answer of the accounts server, which names a failure in `error`, and may do so with status 200. */
export const classifyToken: Classifier = (response) => {
  const parsed = parseJson(response.bodyText, TokenError);
  if (!parsed.ok) return classify(response);
  const { error } = parsed.value;
  if (error === 'Access Denied') return { kind: 'retry', reason: 'rate_limited', diagnostic: { code: error } };
  return refused(['auth_required', messages.auth], { code: error });
};

const WriteFailure = z.looseObject({ data: z.tuple([z.looseObject({ status: z.literal('error') })]) });

/** The meaning of the answer to a write of one record, which can hold the record's failure in a successful answer. */
export const classifyWrite: Classifier = (response) =>
  parseJson(response.bodyText, WriteFailure).ok ? failed(response) : classify(response);
