// What an answer means, in Gimble's terms. Written from this section of https://developers.freshworks.com/crm/api/:
// #error (the status codes, and the error body)
// No Retry-After is documented for a 429. When one comes, it is taken as seconds.
import { type Classification, type Classifier, type HttpResponse, parseJson } from '@gimble/server/connector';
import { z } from 'zod';

const Text = z.union([z.string(), z.number().transform(String)]);
const Message = z.union([Text, z.array(Text).transform((texts) => texts.join(' '))]);
const ErrorBody = z.looseObject({
  errors: z.looseObject({ code: Text.optional().catch(undefined), message: Message.optional().catch(undefined) }),
});
type Code = Extract<Classification, { kind: 'error' }>['error']['code'];
type Meaning = readonly [Code, string];

/** What the connector says for each kind of failure. */
export const messages = {
  auth: 'The CRM refused the credentials. Ask the user to sign in again.',
  permission: 'The user who signed in may not do this in the CRM. Ask an administrator for the missing permission.',
  missing: 'The CRM has no such record.',
  input: 'The CRM refused the input.',
  redirect: 'The CRM answered with a redirect, which Gimble does not follow.',
  rejected: 'The CRM refused the request.',
  down: 'The CRM could not handle the request.',
} as const;

const byStatus = new Map<number, Meaning>([
  [400, ['validation_failed', messages.input]],
  [401, ['auth_required', messages.auth]],
  [403, ['permission_denied', messages.permission]],
  [404, ['not_found', messages.missing]],
]);

const refused = ([code, message]: Meaning, diagnostic: { code?: string; message?: string }): Classification => ({
  kind: 'error',
  error: { code, message, retryable: false },
  diagnostic,
});

/** The delay an answer asks for. */
function delayOf(headers: HttpResponse['headers']) {
  const seconds = Number(headers['retry-after']);
  return Number.isFinite(seconds) && seconds >= 0 ? { afterMs: seconds * 1000 } : {};
}

function failed({ status, headers, bodyText }: HttpResponse): Classification {
  const parsed = parseJson(bodyText, ErrorBody);
  const { code, message } = parsed.ok ? parsed.value.errors : {};
  const vendor = { ...(code === undefined ? {} : { code }), ...(message === undefined ? {} : { message }) };
  if (status === 429) return { kind: 'retry', reason: 'rate_limited', ...delayOf(headers), diagnostic: vendor };
  if (status === 503) return { kind: 'retry', reason: 'unavailable', ...delayOf(headers), diagnostic: vendor };
  if (status >= 500) return refused(['unavailable', messages.down], vendor);
  return refused(byStatus.get(status) ?? ['rejected', messages.rejected], vendor);
}

export const classify: Classifier = (response) => {
  const { status } = response;
  if (status >= 200 && status < 300) return { kind: 'ok' };
  if (status >= 300 && status < 400) return refused(['response_invalid', messages.redirect], {});
  return failed(response);
};
