import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ObjectType } from '../model/operations.js';
import { UsageError } from '../contract/usage-error.js';
import type { Crm, Watch } from '../runtime/api.js';
import type { Target } from '../runtime/connect.js';
import { inspect } from '../runtime/manage.js';
import { amend, disconnect, heldBy, missing, openConnection } from './connections.js';
import { type AppContext, type Ended, never, type Owned } from './context.js';
import { targetFor } from './options.js';
import type { Entry, EntryKey } from './storage.js';

/** What `watch` tells the application. The secret of the watch is in `steps`, when there are any. */
export type StartedWatch = Pick<Watch, 'endsAt' | 'steps'>;

const StoredWatch = z
  .strictObject({
    target: z.string(),
    connectionId: z.string(),
    watch: z.string(),
    objectTypes: z.array(ObjectType).readonly(),
    /** The list this watch is on, when the CRM calls one address for all accounts. */
    account: z.string().exactOptional(),
  })
  .readonly();
type StoredWatch = z.infer<typeof StoredWatch>;

const Watchers = z.strictObject({ watchIds: z.array(z.string()).readonly() }).readonly();

const hourMs = 60 * 60_000;
const dayMs = 24 * hourMs;
/** The owner of what belongs to no single customer. */
const everyone = '*';

const watchKey = (id: string): EntryKey => ({ collection: 'watch', id });
const accountKey = (id: string) => ({ collection: 'account', id, owner: everyone }) as const;
export const accountId = (target: string, tenantId: string) =>
  createHash('sha256')
    .update(JSON.stringify([target, tenantId]))
    .digest('base64url');

/** Changes the list of the watches of one account at the CRM. */
async function relist(ctx: AppContext, id: string, edit: (ids: readonly string[]) => readonly string[]) {
  const { storage } = ctx.input;
  const place = accountKey(id);
  const sealed = (ids: readonly string[]) => ({ value: ctx.vault.seal(place, { watchIds: ids }), dueAt: never });
  await storage.insert({ ...place, ...sealed([]) });
  await storage.change(place, async (current) => {
    const now = ctx.vault.open(current, Watchers);
    const next = edit(now.ok ? now.value.watchIds : []);
    return Promise.resolve(next.length === 0 ? undefined : sealed(next));
  });
}

export async function readWatch(ctx: AppContext, id: string) {
  const entry = await ctx.input.storage.read(watchKey(id));
  const stored = entry && ctx.vault.open(entry, StoredWatch);
  return entry && stored?.ok ? { entry, stored: stored.value } : undefined;
}

/** The ids of the watches of one account at the CRM. */
export async function readAccount(ctx: AppContext, id: string): Promise<readonly string[]> {
  const entry = await ctx.input.storage.read(accountKey(id));
  const list = entry && ctx.vault.open(entry, Watchers);
  return list?.ok === true ? list.value.watchIds : [];
}

/** Deletes a watch, or keeps it for the requests that are still under way. */
async function forget(ctx: AppContext, watchId: string, dueAt?: string): Promise<void> {
  const account = (await readWatch(ctx, watchId))?.stored.account;
  if (account !== undefined) await relist(ctx, account, (ids) => ids.filter((id) => id !== watchId));
  await ctx.input.storage.change(watchKey(watchId), async ({ value }) =>
    Promise.resolve(dueAt === undefined || account !== undefined ? undefined : { value, dueAt }),
  );
}

/** Whether the CRM calls one address for all accounts, and proves that with a secret of the application. */
export const isForApp = ({ connector, options }: Target) => connector.configure(options).changes?.proof === 'app';

/** Halfway to the end, so that a failure can be tried again many times. */
function dueFor({ endsAt }: Watch, now: string): string {
  if (endsAt === undefined) return never;
  const [from, to] = [Date.parse(now), Date.parse(endsAt)];
  return new Date((from + to) / 2).toISOString();
}

interface Made {
  readonly owned: Owned;
  readonly objectTypes: readonly ObjectType[];
  readonly target: Target;
  readonly name: string;
  readonly connection: string;
  readonly started: Watch;
}

/** The list of the account a connection is in, when its CRM calls one address for all accounts. */
function listOf({ target, name, connection }: Made): string | undefined {
  const summary = isForApp(target) ? inspect({ ...target, connection }) : undefined;
  return summary?.ok === true ? accountId(name, summary.value.tenantId) : undefined;
}

/** Stores a watch that runs, and makes it the one of its connection. Gives false when the connection is gone. */
async function store(ctx: AppContext, made: Made): Promise<boolean> {
  const { owned, objectTypes, name, started } = made;
  const { owner, connectionId } = owned;
  const { watchId, watch } = started;
  const account = listOf(made);
  const place = { ...watchKey(watchId), owner };
  const stored: StoredWatch = {
    target: name,
    connectionId,
    watch,
    objectTypes,
    ...(account === undefined ? {} : { account }),
  };
  const dueAt = dueFor(started, ctx.in(0));
  await ctx.input.storage.insert({ ...place, value: ctx.vault.seal(place, stored), dueAt });
  if (account !== undefined) await relist(ctx, account, (ids) => [...ids, watchId]);
  let old: string | undefined;
  const isLinked = await amend(ctx, owned, (connection) => {
    old = connection.watchId;
    return { ...connection, watchId };
  });
  const gone = isLinked ? old : watchId;
  if (gone !== undefined) await forget(ctx, gone, isLinked ? ctx.in(dayMs) : undefined);
  return isLinked;
}

export interface WatchRequest extends Owned {
  readonly objectTypes: readonly ObjectType[];
}

/** Runs work on an open connection, and closes it. */
async function withCrm<T>(ctx: AppContext, owned: Owned, work: (crm: Crm) => Promise<Ended<T>>): Promise<Ended<T>> {
  const opened = await openConnection(ctx, owned);
  if (!opened.ok) return opened;
  try {
    return await work(opened.value);
  } finally {
    await opened.value.close();
  }
}

/** Starts the watch of a connection, in place of the one it has. */
export async function startWatch(ctx: AppContext, asked: WatchRequest): Promise<Ended<StartedWatch>> {
  if (ctx.input.onChanges === undefined) throw new UsageError('Give createApp an onChanges function to watch changes.');
  const { objectTypes, ...owned } = asked;
  const held = await heldBy(ctx, owned);
  if (!held.ok) return held;
  const { target: name, watchId, connection } = held.value.stored;
  const target = await targetFor(ctx, name, owned.owner);
  if (!target.ok) return target;
  const old = watchId === undefined ? undefined : (await readWatch(ctx, watchId))?.stored.watch;
  const address = `${ctx.input.publicUrl}/changes?${new URLSearchParams({ target: name }).toString()}`;
  return withCrm(ctx, owned, async (crm) => {
    const replaces = old === undefined ? {} : { replaces: old };
    const started = await crm.changes.watch({ address, objectTypes, ...replaces });
    if (!started.ok) return started;
    const isStored = await store(ctx, {
      owned,
      objectTypes,
      target: target.value,
      name,
      connection,
      started: started.value,
    });
    if (!isStored) {
      await crm.changes.stop({ watch: started.value.watch });
      return missing;
    }
    const { watchId: _, watch: __, ...shown } = started.value;
    return { ok: true, value: shown };
  });
}

/** Ends the watch of a connection. When the CRM cannot end it, it stays, unless `force` is set. */
export async function endWatch(ctx: AppContext, owned: Owned, force: boolean): Promise<Ended<void>> {
  const held = await heldBy(ctx, owned);
  if (!held.ok) return held;
  const { watchId } = held.value.stored;
  if (watchId === undefined) return { ok: true, value: undefined };
  const watch = (await readWatch(ctx, watchId))?.stored.watch;
  const stopped: Ended<void> =
    watch === undefined
      ? { ok: true, value: undefined }
      : await withCrm(ctx, owned, async (crm) => crm.changes.stop({ watch }));
  if (!stopped.ok && !force) return stopped;
  await forget(ctx, watchId);
  await amend(ctx, owned, ({ watchId: _, ...connection }) => connection);
  return { ok: true, value: undefined };
}

/** Puts off the next look at a watch. Gives false when another server did so first. */
async function claim(ctx: AppContext, id: string): Promise<boolean> {
  let isMine = false;
  await ctx.input.storage.change(watchKey(id), async (current) => {
    isMine = current.dueAt < ctx.in(0);
    return Promise.resolve(isMine ? { value: current.value, dueAt: ctx.in(hourMs) } : current);
  });
  return isMine;
}

/** Replaces a watch that will end, or deletes one that was replaced. Gives the connection when that failed. */
export async function renewWatch(ctx: AppContext, { id, owner }: Entry): Promise<Owned | undefined> {
  if (!(await claim(ctx, id))) return undefined;
  const found = await readWatch(ctx, id);
  if (found === undefined) {
    ctx.runtime.logger?.warn('stored_watch_unreadable', { watchId: id });
    return undefined;
  }
  const { connectionId, objectTypes } = found.stored;
  const held = await heldBy(ctx, { owner, connectionId });
  if (!held.ok || held.value.stored.watchId !== id) {
    await forget(ctx, id);
    return undefined;
  }
  const started = await startWatch(ctx, { owner, connectionId, objectTypes });
  return started.ok ? undefined : { owner, connectionId };
}

/** Ends the watch and the sign-in of a connection, and deletes it. */
export async function disconnectAll(ctx: AppContext, owned: Owned, force: boolean): Promise<Ended<void>> {
  const ended = await endWatch(ctx, owned, force);
  // Without a sign-in nobody can end the watch. Its requests are refused once it is forgotten.
  const isStuck = !ended.ok && ended.error.code === 'auth_required';
  if (isStuck) await endWatch(ctx, owned, true);
  return ended.ok || isStuck || force ? disconnect(ctx, owned, force) : ended;
}
