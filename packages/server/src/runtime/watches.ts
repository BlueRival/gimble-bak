import type { ChangesHandler, StartedWatch, WatchChanges } from '../contract/changes.js';
import { fail, type Outcome } from '../contract/outcome.js';
import { type WatchData, WatchInput } from '../model/changes.js';
import { type ChangeKinds, ObjectType } from '../model/operations.js';
import { ConnectorId, SavedWatch, WatchId } from '../model/primitives.js';
import type { CallContext, ObjectFeatures } from '../contract/connector.js';
import type { ChangesApi, Input, Watch } from './api.js';
import { invalid, unsupportedOperation } from './checks.js';
import { reported } from './output.js';
import { encodeOpaque, parseInput } from './parse.js';
import { openWatch } from './saved.js';
import type { Session } from './session.js';

/** The changes a connection can report: those of the connector, for the objects the connection has. */
export function changesOf(handler: ChangesHandler | undefined, features: ObjectFeatures): ChangeKinds | undefined {
  const own = ObjectType.options.flatMap((objectType) => {
    const kinds = handler?.supports[objectType];
    return kinds === undefined || features[objectType] === undefined ? [] : [[objectType, kinds] as const];
  });
  return own.length === 0 ? undefined : Object.fromEntries(own);
}

/** Opens a saved watch of this connection. */
function ownWatch({ connectorId, tenantId }: Session, saved: string): Outcome<WatchData> {
  const opened = openWatch(saved, ConnectorId.parse(connectorId));
  if (!opened.ok || opened.value.tenantId === tenantId) return opened;
  return fail('validation_failed', 'This saved watch belongs to another account.');
}

/** Asks the CRM for something, with credentials that are valid now. */
async function ask<T>(session: Session, work: (ctx: CallContext) => Promise<Outcome<T>>): Promise<Outcome<T>> {
  const ctx = await session.context(session.versionName);
  return ctx.ok ? work(ctx.value) : ctx;
}

async function end(session: Session, handler: WatchChanges, { attributes }: WatchData): Promise<Outcome<void>> {
  const stopped = await ask(session, async (ctx) => handler.stop(ctx, { attributes }));
  const isGone = !stopped.ok && stopped.error.code === 'not_found';
  return isGone ? { ok: true, value: undefined } : stopped;
}

/** Why this connection cannot watch these objects, or undefined when it can. */
async function refusal({ changes, facts }: Session, objectTypes: readonly ObjectType[]) {
  const features = await facts.features.get('all');
  if (!features.ok) return features;
  const supported = changesOf(changes, features.value);
  const issues = objectTypes.flatMap((objectType, index) =>
    supported?.[objectType] === undefined
      ? [{ path: `objectTypes.${String(index)}`, message: 'This connection cannot report changes of this object.' }]
      : [],
  );
  return issues.length === 0 ? undefined : fail('unsupported', unsupportedOperation.error.message, { issues });
}

/** The address the CRM calls, which names the watch. */
function addressOf(address: string, watchId: WatchId): string {
  const url = new URL(address);
  url.searchParams.set('watch', watchId);
  return url.href;
}

interface Asked {
  readonly input: WatchInput;
  readonly watchId: WatchId;
  readonly secret: string;
}

async function begin(session: Session, handler: ChangesHandler, asked: Asked): Promise<Outcome<StartedWatch>> {
  if (handler.proof === 'app') return { ok: true, value: { attributes: {} } };
  const { input, watchId, secret } = asked;
  const objectTypes = [...new Set(input.objectTypes)];
  return ask(session, async (ctx) =>
    handler.start(ctx, { address: addressOf(input.address, watchId), secret, objectTypes }),
  );
}

/** Stops the watch that a new one took the place of. The new one runs, so a failure is only told to the operator. */
async function endReplaced(session: Session, handler: ChangesHandler, old: WatchData | undefined): Promise<void> {
  if (old === undefined || handler.proof === 'app') return;
  const stopped = await end(session, handler, old);
  if (stopped.ok) return;
  const { env, versionName } = session;
  await reported({ env, origin: session.origin(versionName), operation: 'changes.stop' }, stopped);
}

interface Prepared {
  readonly handler: ChangesHandler;
  readonly input: WatchInput;
  /** The watch to stop once the new one runs. */
  readonly old: WatchData | undefined;
}

/** Checks everything that can be checked before the CRM is asked. */
async function prepare(session: Session, given: Input<typeof WatchInput>): Promise<Outcome<Prepared>> {
  const { changes: handler } = session;
  if (handler === undefined) return unsupportedOperation;
  const parsed = parseInput(given, WatchInput);
  if (!parsed.ok) return invalid(parsed.issues);
  const input = parsed.value;
  const old = input.replaces === undefined ? undefined : ownWatch(session, input.replaces);
  if (old?.ok === false) return old;
  const refused = await refusal(session, input.objectTypes);
  return refused ?? { ok: true, value: { handler, input, old: old?.value } };
}

/** Starts a watch, then stops the one it takes the place of, so that no change is missed in between. */
export async function startWatch(session: Session, given: Input<typeof WatchInput>): Promise<Outcome<Watch>> {
  const prepared = await prepare(session, given);
  if (!prepared.ok) return prepared;
  const { handler, input, old } = prepared.value;
  const { tenantId, env } = session;
  const [watchId, secret] = [WatchId.parse(env.random.id()), env.random.id()];
  const started = await begin(session, handler, { input, watchId, secret });
  if (!started.ok) return started;
  await endReplaced(session, handler, old);
  const { attributes, ...rest } = started.value;
  const connectorId = ConnectorId.parse(session.connectorId);
  const { objectTypes } = input;
  const data: WatchData = { format: 1, connectorId, watchId, tenantId, objectTypes, secret, attributes };
  const watch = SavedWatch.parse(encodeOpaque(data));
  return { ok: true, value: { watchId, watch, ...rest } };
}

export async function stopWatch(
  session: Session,
  { watch }: Parameters<ChangesApi['stop']>[0],
): Promise<Outcome<void>> {
  const { changes: handler } = session;
  if (handler === undefined) return unsupportedOperation;
  const opened = ownWatch(session, watch);
  if (!opened.ok) return opened;
  return handler.proof === 'app' ? { ok: true, value: undefined } : end(session, handler, opened.value);
}
