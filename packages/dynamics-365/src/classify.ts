// What a Dataverse response means, in Gimble's terms. Written from:
// webapi/compose-http-requests-handle-errors
// (status codes, and the error body)
// webapi/manage-duplicate-detection-create-update
// (0x80040333, a duplicate, with status 500)
// api-limits (429 with Retry-After in seconds)
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (the errors of the token address)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { type Classification, type Classifier, type HttpResponse, parseJson } from '@gimble/server/connector';
import { z } from 'zod';

const ErrorBody = z.looseObject({
  error: z.looseObject({ code: z.string().optional(), message: z.string().optional() }),
});
const TokenError = z.looseObject({ error: z.string() });
type Code = Extract<Classification, { kind: 'error' }>['error']['code'];
type Meaning = readonly [Code, string];

/** What the connector says for each kind of failure. */
export const messages = {
  auth: 'The CRM refused the credentials. Ask the user to sign in again.',
  permission: 'The user who signed in may not do this in the CRM. Ask an administrator for the missing permission.',
  missing: 'The CRM has no such record.',
  input: 'The CRM refused the input.',
  duplicate: 'The CRM has one like this. Read that one instead of making another.',
  conflict: 'The record changed in the CRM in the meantime. Read it again.',
  redirect: 'The CRM answered with a redirect, which Gimble does not follow.',
  rejected: 'The CRM refused the request.',
  app: 'The sign-in service refused this application. Check its client id and secret.',
  down: 'The CRM could not handle the request.',
} as const;

const duplicateCode = '0x80040333';
const byStatus = new Map<number, Meaning>([
  [400, ['validation_failed', messages.input]],
  [401, ['auth_required', messages.auth]],
  [403, ['permission_denied', messages.permission]],
  [404, ['not_found', messages.missing]],
  [412, ['conflict', messages.conflict]],
  [413, ['validation_failed', messages.input]],
]);

const refused = ([code, message]: Meaning, diagnostic: { code?: string; message?: string }): Classification => ({
  kind: 'error',
  error: { code, message, retryable: false },
  diagnostic,
});

/** The answers that ask for another try, which a request gets when it is safe to send again. */
const retried = new Map<number, 'rate_limited' | 'unavailable'>([
  [429, 'rate_limited'],
  [503, 'unavailable'],
]);

/** The delay an answer asks for, which comes in seconds. */
function delayOf(headers: HttpResponse['headers']) {
  const seconds = Number(headers['retry-after']);
  return Number.isFinite(seconds) && seconds >= 0 ? { afterMs: seconds * 1000 } : {};
}

function failed({ status, headers, bodyText }: HttpResponse): Classification {
  const parsed = parseJson(bodyText, ErrorBody);
  const { code, message } = parsed.ok ? parsed.value.error : {};
  const vendor = { ...(code === undefined ? {} : { code }), ...(message === undefined ? {} : { message }) };
  const reason = retried.get(status);
  if (reason !== undefined) return { kind: 'retry', reason, ...delayOf(headers), diagnostic: vendor };
  if (code === duplicateCode) return refused(['duplicate', messages.duplicate], vendor);
  if (status >= 500) return refused(['unavailable', messages.down], vendor);
  return refused(byStatus.get(status) ?? ['rejected', messages.rejected], vendor);
}

export const classify: Classifier = (response) => {
  const { status } = response;
  if (status >= 200 && status < 300) return { kind: 'ok' };
  if (status >= 300 && status < 400) return refused(['response_invalid', messages.redirect], {});
  return failed(response);
};

/** The errors of the token address that are about the application, not the user. */
const appErrors: ReadonlySet<string> = new Set(['invalid_client', 'unauthorized_client', 'invalid_scope']);

/** The meaning of an answer of the token address, which names a failure in `error`. */
export const classifyToken: Classifier = (response) => {
  const parsed = parseJson(response.bodyText, TokenError);
  if (!parsed.ok || response.status === 429 || response.status >= 500) return classify(response);
  const { error: code } = parsed.value;
  return refused(appErrors.has(code) ? ['rejected', messages.app] : ['auth_required', messages.auth], { code });
};
