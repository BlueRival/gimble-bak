import type { RecordChange } from '../model/changes.js';
import { receiveChanges } from '../runtime/receive.js';
import type { AppContext, Ended, ReceivedChanges } from './context.js';
import { targetFor } from './options.js';
import { accountId, isForApp, readAccount, readWatch } from './watches.js';

type Received = Ended<readonly RecordChange[]>;

const [done, refused, failed] = [200, 401, 500] as const;
const statusOf = (got: Received) => {
  if (got.ok) return done;
  return got.error.code === 'permission_denied' ? refused : failed;
};

/** What `receiveChanges` takes. The address is the public one, which the CRM may have signed. */
async function requestOf({ input }: AppContext, sent: Request) {
  return {
    method: sent.method,
    url: `${input.publicUrl}/changes${new URL(sent.url).search}`,
    headers: Object.fromEntries(sent.headers),
    body: new Uint8Array(await sent.arrayBuffer()),
  };
}

interface Arrived {
  readonly ctx: AppContext;
  readonly sent: Request;
  /** The name of the target in the address. */
  readonly name: string;
}

/** Tells the application. It throws when the application does, so that the CRM sends the request again. */
async function deliver({ input }: AppContext, received: ReceivedChanges): Promise<void> {
  if (received.changes.length > 0) await input.onChanges?.(received);
}

/** A request for one watch, which holds the secret that proves it. */
async function forWatch({ ctx, sent, name }: Arrived, watchId: string): Promise<number> {
  const found = await readWatch(ctx, watchId);
  if (found?.stored.target !== name) return refused;
  const { owner } = found.entry;
  const target = await targetFor(ctx, name, owner);
  // The proof of such a CRM is for the changes of all accounts, so it proves nothing about one watch.
  if (!target.ok || isForApp(target.value)) return refused;
  const { connectionId, watch } = found.stored;
  const findWatch = async () => Promise.resolve(watch);
  const got = await receiveChanges({ ...ctx.runtime, ...target.value, request: await requestOf(ctx, sent), findWatch });
  if (got.ok) await deliver(ctx, { owner, connectionId, changes: got.value });
  return statusOf(got);
}

/** Gives the changes of one account to every connection that watches it. */
async function share(ctx: AppContext, watchIds: readonly string[], changes: readonly RecordChange[]): Promise<void> {
  for (const watchId of watchIds) {
    const found = await readWatch(ctx, watchId);
    if (found === undefined) continue;
    const { connectionId, objectTypes } = found.stored;
    const own = changes.filter(({ objectType }) => objectTypes.includes(objectType));
    await deliver(ctx, { owner: found.entry.owner, connectionId, changes: own });
  }
}

/** A request with the changes of any number of accounts, which a secret of the application proves. */
async function forApp({ ctx, sent, name }: Arrived): Promise<number> {
  const target = await targetFor(ctx, name, undefined);
  if (!target.ok || !isForApp(target.value)) return refused;
  const findWatch = async () => Promise.resolve(undefined);
  const got = await receiveChanges({ ...ctx.runtime, ...target.value, request: await requestOf(ctx, sent), findWatch });
  if (!got.ok) return statusOf(got);
  for (const tenantId of new Set(got.value.map((change) => change.tenantId))) {
    const watchIds = await readAccount(ctx, accountId(name, tenantId));
    await share(
      ctx,
      watchIds,
      got.value.filter((change) => change.tenantId === tenantId),
    );
  }
  return done;
}

/** Answers a request in which a CRM says that records changed. Nobody is signed in: the request proves itself. */
export async function receive(ctx: AppContext, sent: Request): Promise<Response> {
  const query = new URL(sent.url).searchParams;
  const [name, watchId] = [query.get('target') ?? '', query.get('watch')];
  const arrived = { ctx, sent, name };
  let status: number = failed;
  try {
    status = await (watchId === null ? forApp(arrived) : forWatch(arrived, watchId));
  } catch {
    ctx.runtime.logger?.error('changes_not_taken', { target: name });
  }
  return new Response(null, { status, headers: { 'cache-control': 'no-store' } });
}
