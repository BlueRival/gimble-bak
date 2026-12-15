import type { Classification, Classifier, HttpClient, HttpRequest, HttpResponse } from '../contract/http.js';
import { fail, type Failure, type Outcome } from '../contract/outcome.js';
import type { Limit, Limiter } from '../contract/services.js';
import type { Credentials, QuotaReading } from '../model/connection.js';
import { bounded } from './bounded.js';
import { describe, describeIssues } from './describe.js';
import type { Environment } from './environment.js';
import { allowedUrl } from './hosts.js';
import { parseJson } from './parse.js';
import { type Origin, report, runHook, type Site } from './report.js';
import { basicSignature, buildRequest, type Signature } from './request.js';
import { gaveUp, retryDelay } from './retry.js';

const defaultTimeoutMs = 30_000;

/** Puts the grant on requests, and keeps to the limits that come with it. */
export interface Access {
  /** Credentials that are valid now. */
  current: () => Promise<Outcome<Credentials>>;
  /** Credentials that take the place of ones the CRM has just refused. */
  renew: (refused: Credentials) => Promise<Outcome<Credentials>>;
  apply: (credentials: Credentials) => Signature;
  readonly limiter: Limiter;
  limits: (operation: string) => readonly Limit[];
  onQuota: (quota: QuotaReading) => void;
}

export interface HttpSettings {
  readonly env: Environment;
  readonly origin: Origin;
  readonly allowedHosts: readonly string[];
  readonly signal: AbortSignal;
  readonly timeoutMs?: number;
  /** Absent during sign-in and refresh, when there is no grant to use. */
  readonly access?: Access;
}

/** One request on its way, with what does not change between attempts. */
interface Job {
  readonly request: HttpRequest;
  readonly url: URL;
  readonly classify: Classifier;
}

type Refusal = Exclude<Classification, { kind: 'ok' }>;

/** What came of one attempt. `status` is for the operator, and absent when no response arrived. */
type Reply =
  | { readonly kind: 'accepted'; readonly response: HttpResponse }
  | { readonly kind: 'refused'; readonly refusal: Refusal; readonly status?: number }
  | { readonly kind: 'aborted' };

/** What came of a request after its last attempt. */
interface Ended {
  readonly outcome: Outcome<HttpResponse>;
  readonly status?: number;
}

/** One attempt to send a request. The first attempt is 1. */
interface Attempt {
  readonly job: Job;
  readonly signature: Signature;
  readonly number: number;
}

/** Ends the exchange of one attempt, and is told the moment the request goes out. */
interface Watch {
  readonly stop: AbortSignal;
  readonly onSent: () => void;
}

/** A refused attempt, and what may be tried next. */
interface Refused {
  readonly refusal: Refusal;
  readonly request: HttpRequest;
  readonly attempt: number;
  /** Credentials the CRM refused and that may still be renewed. */
  readonly renewable: Credentials | undefined;
}

interface Signed {
  readonly signature: Signature;
  /** Present when the request carries the grant. */
  readonly credentials?: Credentials;
}

/** The answer of every call on a closed handle. */
export const aborted = fail('aborted', 'The connection was closed before the call was done.');

async function sign(access: Access | undefined, { auth }: HttpRequest): Promise<Outcome<Signed>> {
  if (auth === 'none') return { ok: true, value: { signature: {} } };
  if (auth !== 'grant') return { ok: true, value: { signature: basicSignature(auth.user, auth.password) } };
  if (access === undefined) return fail('internal', 'The connector asked for a grant where there is none yet.');
  const credentials = await access.current();
  if (!credentials.ok) return credentials;
  return { ok: true, value: { signature: access.apply(credentials.value), credentials: credentials.value } };
}

function siteOf({ env, origin }: HttpSettings, { operation }: HttpRequest): Site {
  return { env, origin, operation };
}

/** Tells the hook of the operator that an attempt went out, and how it ended. */
function onRequest({ env, origin }: HttpSettings, attempt: Attempt, end: { sentAt: number; status?: number }) {
  const { connectionId } = origin;
  return runHook(env, 'onRequest', () =>
    env.hooks.onRequest?.({
      connectorId: origin.connectorId,
      ...(connectionId === undefined ? {} : { connectionId }),
      operation: attempt.job.request.operation,
      ...(end.status === undefined ? {} : { status: end.status }),
      attempt: attempt.number,
      durationMs: env.clock.now() - end.sentAt,
    }),
  );
}

/** Waits for the limiter, sends, and reads the whole response. Rejects when no response arrives. */
async function exchange(
  { env, access }: HttpSettings,
  { job: { request, url }, signature }: Attempt,
  { stop, onSent }: Watch,
): Promise<HttpResponse | undefined> {
  const limits = request.auth === 'grant' ? access?.limits(request.operation) : undefined;
  const release = await access?.limiter.acquire(limits ?? [], stop);
  try {
    if (stop.aborted) return undefined;
    onSent();
    const built = buildRequest(request, url, signature);
    const response = await env.fetch(built.url, { ...built.init, signal: stop });
    const bodyText = await response.text();
    return { status: response.status, headers: Object.fromEntries(response.headers), bodyText };
  } finally {
    release?.();
  }
}

function read(access: Access | undefined, response: HttpResponse, classify: Classifier): Reply {
  const classification = classify(response);
  if (classification.kind !== 'error' && classification.quota !== undefined) access?.onQuota(classification.quota);
  if (classification.kind === 'ok') return { kind: 'accepted', response };
  return { kind: 'refused', refusal: classification, status: response.status };
}

/** The reply when no response arrived. `lost` says why. */
function noResponse(timedOut: boolean, lost: string): Reply {
  const reason = timedOut ? 'timeout' : 'unavailable';
  return { kind: 'refused', refusal: { kind: 'retry', reason, diagnostic: { message: lost } } };
}

async function send(settings: HttpSettings, attempt: Attempt): Promise<Reply> {
  const { env, signal } = settings;
  const { request, classify } = attempt.job;
  let sentAt: number | undefined;
  let lost = 'No response arrived in time.';
  const onSent = () => {
    sentAt = env.clock.now();
  };
  const timeoutMs = request.timeoutMs ?? settings.timeoutMs ?? defaultTimeoutMs;
  const ended = await bounded(env.clock, { timeoutMs, signal }, (stop) =>
    exchange(settings, attempt, { stop, onSent }).catch((error: unknown) => {
      lost = describe(error);
      return undefined;
    }),
  );
  const response = ended.kind === 'done' ? ended.value : undefined;
  const status = response === undefined ? {} : { status: response.status };
  if (sentAt !== undefined) await onRequest(settings, attempt, { sentAt, ...status });
  if (response !== undefined) return read(settings.access, response, classify);
  if (signal.aborted) return { kind: 'aborted' };
  return noResponse(ended.kind === 'timeout', lost);
}

/** Tries to go on after a refusal. Returns undefined when the request can be sent again. */
async function recover(
  { env, signal, access }: HttpSettings,
  { refusal, request: { retrySafe }, attempt, renewable }: Refused,
): Promise<Failure | undefined> {
  if (refusal.kind === 'retry') {
    const waitMs = retryDelay({ attempt, retrySafe, afterMs: refusal.afterMs }, env.random.fraction);
    if (waitMs === undefined) return gaveUp(refusal, retrySafe);
    await env.clock.sleep(waitMs, signal);
    return undefined;
  }
  const { error, diagnostic } = refusal;
  const failure: Failure = { ok: false, error, ...(diagnostic === undefined ? {} : { diagnostic }) };
  if (error.code !== 'auth_required' || access === undefined || renewable === undefined) return failure;
  const renewed = await access.renew(renewable);
  return renewed.ok ? undefined : { ...failure, ...renewed };
}

async function run(settings: HttpSettings, job: Job): Promise<Ended> {
  const { request } = job;
  let attempt = 1;
  let renewed = false;
  while (!settings.signal.aborted) {
    const signed = await sign(settings.access, request);
    if (!signed.ok) return { outcome: signed };
    const { signature, credentials } = signed.value;
    const reply = await send(settings, { job, signature, number: attempt });
    if (reply.kind === 'aborted') break;
    if (reply.kind === 'accepted') return { outcome: { ok: true, value: reply.response } };
    const { refusal, kind: _kind, ...answer } = reply;
    const renewable = renewed ? undefined : credentials;
    const failure = await recover(settings, { refusal, request, attempt, renewable });
    if (failure !== undefined) return { ...answer, outcome: failure };
    // A refused token says nothing about the request itself, so sending it again is not a retry.
    if (refusal.kind === 'retry') attempt += 1;
    else renewed = true;
  }
  return { outcome: aborted };
}

async function reported(site: Site, failure: Failure, status?: number): Promise<Failure> {
  return { ok: false, error: await report(site, failure, status) };
}

async function text(
  settings: HttpSettings,
  request: HttpRequest,
  classify: Classifier,
): Promise<Outcome<HttpResponse>> {
  const url = allowedUrl(request.url, settings.allowedHosts);
  const site = siteOf(settings, request);
  if (url === undefined) {
    return reported(site, fail('internal', 'The connector tried to reach an address it may not send data to.'));
  }
  const { outcome, status } = await run(settings, { request, url, classify });
  return outcome.ok ? outcome : reported(site, outcome, status);
}

export function createHttpClient(settings: HttpSettings): HttpClient {
  return {
    text: (request, classify) => text(settings, request, classify),
    json: async (request, schema, classify) => {
      const answered = await text(settings, request, classify);
      if (!answered.ok) return answered;
      const parsed = parseJson(answered.value.bodyText, schema);
      if (parsed.ok) return { ok: true, value: { value: parsed.value, response: answered.value } };
      const failure = fail('response_invalid', 'The CRM sent an answer that Trailboss does not understand.');
      const diagnostic = { message: describeIssues(parsed.issues) };
      return reported(siteOf(settings, request), { ...failure, diagnostic }, answered.value.status);
    },
  };
}
