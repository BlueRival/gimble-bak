import { z } from 'zod';
import type { ChangesHandler, IncomingRequest, VendorChange } from '../contract/changes.js';
import { fail, type Outcome } from '../contract/outcome.js';
import { RecordChange, type WatchData } from '../model/changes.js';
import type { ConnectorId } from '../model/primitives.js';
import type { Result } from '../model/result.js';
import { invalid, unsupportedOperation } from './checks.js';
import type { Target } from './connect.js';
import { createEnvironment, type Runtime } from './environment.js';
import { received } from './output.js';
import { finish } from './report.js';
import { openWatch } from './saved.js';

/** A request the application received, as its web server gives it. */
export interface ReceivedRequest {
  readonly method: string;
  /** The whole public address the CRM called, with its query. Behind a proxy it is not the one the server sees. */
  readonly url: string;
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  /** The bytes of the body as they arrived. A body that was parsed and written again fails the check. */
  readonly body: Uint8Array;
}

export interface ReceiveInput extends Target, Runtime {
  readonly request: ReceivedRequest;
  /** Gives the saved watch with this id, or undefined when the application has none. */
  readonly findWatch: (watchId: string) => Promise<string | undefined>;
}

const Changes = z.array(RecordChange).readonly();

const unproven = fail('permission_denied', 'This request does not prove that it came from the CRM.');
const notText = fail('response_invalid', 'The body of this request is not text.');
const lookupFailed = fail('unavailable', 'The findWatch function of the application failed.', { retryable: true });

function textOf(body: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    return undefined;
  }
}

function incoming({ method, url, headers, body: bytes }: ReceivedRequest): Outcome<IncomingRequest> {
  if (!URL.canParse(url)) {
    return invalid([{ path: 'request.url', message: 'Give the whole address, with the host the CRM called.' }]);
  }
  const body = textOf(bytes);
  if (body === undefined) return notText;
  const named = Object.entries(headers).flatMap(([name, value]) =>
    value === undefined ? [] : [[name.toLowerCase(), typeof value === 'string' ? value : value.join(', ')] as const],
  );
  return { ok: true, value: { method: method.toUpperCase(), url, headers: Object.fromEntries(named), body } };
}

/** The watch that the address of the request names. */
async function watchFor({ request, findWatch }: ReceiveInput, connectorId: ConnectorId): Promise<Outcome<WatchData>> {
  const watchId = new URL(request.url).searchParams.get('watch');
  if (watchId === null) return unproven;
  let saved: string | undefined;
  try {
    saved = await findWatch(watchId);
  } catch {
    return lookupFailed;
  }
  if (saved === undefined) return unproven;
  const opened = openWatch(saved, connectorId);
  return opened.ok && opened.value.watchId !== watchId ? unproven : opened;
}

/** The changes of the objects watched, with the account of the watch. A request that names another is refused. */
function ofWatch(
  changes: readonly VendorChange[],
  { tenantId, objectTypes }: WatchData,
): Outcome<readonly VendorChange[]> {
  if (changes.some((change) => change.tenantId !== undefined && change.tenantId !== tenantId)) return unproven;
  const watched = changes.filter(({ objectType }) => objectTypes.includes(objectType));
  return { ok: true, value: watched.map((change) => ({ ...change, tenantId })) };
}

async function read(
  input: ReceiveInput,
  handler: ChangesHandler,
  now: number,
): Promise<Outcome<readonly VendorChange[]>> {
  const request = incoming(input.request);
  if (!request.ok) return request;
  if (handler.proof === 'app') return handler.read(request.value, { now });
  const watch = await watchFor(input, input.connector.manifest.id);
  if (!watch.ok) return watch;
  const changes = handler.read(request.value, { now, secret: watch.value.secret });
  return changes.ok ? ofWatch(changes.value, watch.value) : changes;
}

/** Each change once: of those that say the same, the last one. */
function distinct(changes: readonly RecordChange[]): readonly RecordChange[] {
  const keyOf = ({ tenantId, objectType, id, change, mergedInto }: RecordChange) =>
    JSON.stringify([tenantId, objectType, id, change, mergedInto ?? null]);
  const last = new Map(changes.map((change, index) => [keyOf(change), index]));
  return changes.filter((change, index) => last.get(keyOf(change)) === index);
}

/**
 * Checks that a request came from the CRM, and gives the records it says have changed. It sends nothing. The same
 * change can arrive more than once and out of order, so read the record instead of trusting the order.
 */
export async function receiveChanges(input: ReceiveInput): Promise<Result<readonly RecordChange[]>> {
  const { connector, options } = input;
  const { changes: handler } = connector.configure(options);
  const env = createEnvironment(input);
  const origin = { connectorId: connector.manifest.id, version: 'unknown' };
  const site = { env, origin, operation: 'changes.receive' };
  if (handler === undefined) return finish(site, unsupportedOperation);
  const checked = await received(site, Changes, await read(input, handler, env.clock.now()));
  return finish(site, checked.ok ? { ok: true, value: distinct(checked.value) } : checked);
}
