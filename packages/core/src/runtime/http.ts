import type { Classification, Classifier, HttpClient, HttpRequest, HttpResponse } from '../contract/http.js';
import { fail, type Failure, type Outcome } from '../contract/outcome.js';
import type { Limit, Limiter } from '../contract/services.js';
import type { Credentials, QuotaReading } from '../model/connection.js';
import { bounded } from './bounded.js';
import type { Environment } from './environment.js';
import { allowedUrl } from './hosts.js';
import { parseJson } from './parse.js';
import { type Origin, report, runHook } from './report.js';
import { basicSignature, buildRequest, type Signature } from './request.js';
import { gaveUp, retryDelay } from './retry.js';

const defaultTimeoutMs = 30_000;

/** Puts the grant on requests, and keeps to the limits that come with it. */
export interface Access {
  /** Credentials that are valid now. */
  current(signal: AbortSignal): Promise<Outcome<Credentials>>;
  /** Credentials that take the place of ones the CRM has just refused. */
  renew(refused: Credentials, signal: AbortSignal): Promise<Outcome<Credentials>>;
  apply(credentials: Credentials): Signature;
  readonly limiter: Limiter;
  limits(operation: string): readonly Limit[];
  onQuota(quota: QuotaReading): void;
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

interface Signed {
  readonly signature: Signature;
  /** Present when the request carries the grant. */
  readonly credentials?: Credentials;
}

const aborted = fail('aborted', 'The connection was closed before the call was done.');

function describe(error: unknown): string {
  if (!(error instanceof Error)) return 'No response arrived.';
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message;
}

export function createHttpClient(settings: HttpSettings): HttpClient {
  const { env, origin, allowedHosts, signal, access } = settings;
  const { clock } = env;

  const sign = async ({ auth }: HttpRequest): Promise<Outcome<Signed>> => {
    if (auth === 'none') return { ok: true, value: { signature: {} } };
    if (auth !== 'grant') return { ok: true, value: { signature: basicSignature(auth.user, auth.password) } };
    if (access === undefined) return fail('internal', 'The connector asked for a grant where there is none yet.');
    const credentials = await access.current(signal);
    if (!credentials.ok) return credentials;
    return { ok: true, value: { signature: access.apply(credentials.value), credentials: credentials.value } };
  };

  const onRequest = (request: HttpRequest, attempt: number, sentAt: number, status?: number): Promise<void> =>
    runHook(env, 'onRequest', () =>
      env.hooks.onRequest?.({
        connectorId: origin.connectorId,
        ...(origin.connectionId === undefined ? {} : { connectionId: origin.connectionId }),
        operation: request.operation,
        ...(status === undefined ? {} : { status }),
        attempt,
        durationMs: clock.now() - sentAt,
      }),
    );

  /** Waits for the limiter, sends, and reads the whole response. Rejects when no response arrives. */
  const exchange = async (
    { request, url }: Job,
    signature: Signature,
    stop: AbortSignal,
    onSent: () => void,
  ): Promise<HttpResponse | undefined> => {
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
  };

  const read = (response: HttpResponse, classify: Classifier): Reply => {
    const classification = classify(response);
    if (classification.kind !== 'error' && classification.quota !== undefined) access?.onQuota(classification.quota);
    if (classification.kind === 'ok') return { kind: 'accepted', response };
    return { kind: 'refused', refusal: classification, status: response.status };
  };

  const send = async (job: Job, signature: Signature, attempt: number): Promise<Reply> => {
    let sentAt: number | undefined;
    let lost = 'No response arrived in time.';
    const onSent = () => {
      sentAt = clock.now();
    };
    const timeoutMs = job.request.timeoutMs ?? settings.timeoutMs ?? defaultTimeoutMs;
    const ended = await bounded(clock, timeoutMs, signal, (stop) =>
      exchange(job, signature, stop, onSent).catch((error: unknown) => {
        lost = describe(error);
        return undefined;
      }),
    );
    const response = ended.kind === 'done' ? ended.value : undefined;
    if (sentAt !== undefined) await onRequest(job.request, attempt, sentAt, response?.status);
    if (response !== undefined) return read(response, job.classify);
    if (signal.aborted) return { kind: 'aborted' };
    const reason = ended.kind === 'timeout' ? 'timeout' : 'unavailable';
    return { kind: 'refused', refusal: { kind: 'retry', reason, diagnostic: { message: lost } } };
  };

  /** Tries to go on after a refusal. Returns undefined when the request can be sent again. */
  const recover = async (
    refusal: Refusal,
    { retrySafe }: HttpRequest,
    attempt: number,
    renewable: Credentials | undefined,
  ): Promise<Failure | undefined> => {
    if (refusal.kind === 'retry') {
      const waitMs = retryDelay(attempt, retrySafe, refusal.afterMs, env.random.fraction);
      if (waitMs === undefined) return gaveUp(refusal, retrySafe);
      await clock.sleep(waitMs, signal);
      return undefined;
    }
    const { error, diagnostic } = refusal;
    const failure: Failure = { ok: false, error, ...(diagnostic === undefined ? {} : { diagnostic }) };
    if (error.code !== 'auth_required' || access === undefined || renewable === undefined) return failure;
    const renewed = await access.renew(renewable, signal);
    return renewed.ok ? undefined : { ...failure, ...renewed };
  };

  const run = async (job: Job): Promise<Ended> => {
    let attempt = 1;
    let renewed = false;
    while (!signal.aborted) {
      const signed = await sign(job.request);
      if (!signed.ok) return { outcome: signed };
      const { signature, credentials } = signed.value;
      const reply = await send(job, signature, attempt);
      if (reply.kind === 'aborted') break;
      if (reply.kind === 'accepted') return { outcome: { ok: true, value: reply.response } };
      const { refusal, kind: _kind, ...answer } = reply;
      const failure = await recover(refusal, job.request, attempt, renewed ? undefined : credentials);
      if (failure !== undefined) return { ...answer, outcome: failure };
      // A refused token says nothing about the request itself, so sending it again is not a retry.
      if (refusal.kind === 'retry') attempt += 1;
      else renewed = true;
    }
    return { outcome: aborted };
  };

  const reported = async (request: HttpRequest, failure: Failure, status?: number): Promise<Failure> => ({
    ok: false,
    error: await report(env, origin, request.operation, failure, status),
  });

  const text = async (request: HttpRequest, classify: Classifier): Promise<Outcome<HttpResponse>> => {
    const url = allowedUrl(request.url, allowedHosts);
    if (url === undefined) {
      return reported(request, fail('internal', 'The connector tried to reach an address it may not send data to.'));
    }
    const { outcome, status } = await run({ request, url, classify });
    return outcome.ok ? outcome : reported(request, outcome, status);
  };

  return {
    text,
    json: async (request, schema, classify) => {
      const answered = await text(request, classify);
      if (!answered.ok) return answered;
      const parsed = parseJson(answered.value.bodyText, schema);
      if (parsed.ok) return { ok: true, value: { value: parsed.value, response: answered.value } };
      const message = parsed.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ');
      const failure = fail('response_invalid', 'The CRM sent an answer that Gimble does not understand.');
      return reported(request, { ...failure, diagnostic: { message } }, answered.value.status);
    },
  };
}
