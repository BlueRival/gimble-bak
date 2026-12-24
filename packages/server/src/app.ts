// The optional layer for the server of an application: sign-in routes and stored connections. A package for a web
// framework calls `handle`, and a package for a database implements `Storage`. Neither knows the other.
import { UsageError } from './contract/usage-error.js';
import type { Result } from './model/result.js';
import {
  type ConnectionInfo,
  listConnections,
  openConnection,
  type Renewal,
  renewConnection,
} from './app/connections.js';
import type { AppContext, AppInput, Caller, Ended, Owned } from './app/context.js';
import { type OptionsStore, optionsStore } from './app/options.js';
import { handle } from './app/routes.js';
import {
  disconnectAll,
  endWatch,
  renewWatch,
  type StartedWatch,
  startWatch,
  type WatchRequest,
} from './app/watches.js';
import { createVault } from './app/vault.js';
import type { Crm } from './runtime/api.js';
import { finish } from './runtime/report.js';
import { createEnvironment, systemClock } from './runtime/environment.js';

export type { ConnectionInfo } from './app/connections.js';
export type { StartedWatch, WatchRequest } from './app/watches.js';
export type { OptionsStore, OwnedTarget } from './app/options.js';
export type { AppInput, Caller, Ended, Owned, ReceivedChanges, ShownStep } from './app/context.js';
export type { Collection, Entry, EntryContent, EntryKey, Storage } from './app/storage.js';

/** What one run of `maintain` did. */
export interface Maintained {
  readonly renewed: number;
  /** The connections that work again only after a person signs in. */
  readonly signInNeeded: readonly Owned[];
  /** The connections that could not be renewed now. They are tried again after a day. */
  readonly failed: readonly Owned[];
  /** The connections whose watch will end and could not be started again now. That is tried again after an hour. */
  readonly watchesFailed: readonly Owned[];
}

export interface App {
  /** Answers a request to one of the routes. `caller` is undefined when nobody is signed in to the application. */
  handle: (request: Request, caller: Caller | undefined) => Promise<Response>;
  /** Opens a stored connection of a customer. Close the `Crm` when the work is done. */
  open: (connection: Owned) => Promise<Result<Crm>>;
  /** The connections of a customer, sorted by id, 100 at a time. */
  connections: (query: { readonly owner: string; readonly after?: string }) => Promise<readonly ConnectionInfo[]>;
  /** Ends the sign-in at the CRM and deletes the connection, which stays when that fails, unless `force` is true. */
  disconnect: (connection: Owned & { readonly force?: boolean }) => Promise<Ended<void>>;
  /**
   * Asks the CRM to report the changes of a connection, which go to `onChanges`. A connection has one watch, and a new
   * one takes the place of the old one. Show `steps`, when there are any, to an administrator of the CRM account.
   */
  watch: (input: WatchRequest) => Promise<Ended<StartedWatch>>;
  /** Ends the watch of a connection. It stays when the CRM cannot end it. */
  unwatch: (connection: Owned) => Promise<Ended<void>>;
  /** Connector options that customers bring themselves. Let only an administrator of the customer change them. */
  readonly options: OptionsStore;
  /**
   * Renews connections that nobody used for a week, because an unused sign-in ends at some CRMs, and deletes setups
   * that ended. Call it about once an hour. It looks at no more than 100 connections each time, those due first.
   */
  maintain: () => Promise<Maintained>;
}

const pageSize = 100;

function contextOf(input: AppInput): AppContext {
  const { publicUrl, returnTo, storage: _, keys, target: __, onChanges: ___, ...runtime } = input;
  if (!URL.canParse(publicUrl) || !URL.canParse(returnTo)) {
    throw new UsageError('Give publicUrl and returnTo as whole addresses, such as https://app.example.com/crm.');
  }
  const { clock = systemClock } = runtime;
  return {
    input: { ...input, publicUrl: publicUrl.replace(/\/$/, '') },
    runtime,
    vault: createVault(keys),
    in: (ms) => new Date(clock.now() + ms).toISOString(),
  };
}

async function opened(ctx: AppContext, owned: Owned): Promise<Result<Crm>> {
  const got = await openConnection(ctx, owned);
  if (got.ok) return got;
  const origin = { connectorId: 'unknown', version: 'unknown', connectionId: owned.connectionId };
  return finish({ env: createEnvironment(ctx.runtime), origin, operation: 'open' }, got);
}

async function maintained(ctx: AppContext): Promise<Maintained> {
  const { storage } = ctx.input;
  const due = { before: ctx.in(0), limit: pageSize };
  for (const setup of await storage.due({ collection: 'setup', ...due })) {
    await storage.change(setup, async () => Promise.resolve(undefined));
  }
  const looked: { readonly owned: Owned; readonly came: Renewal }[] = [];
  for (const entry of await storage.due({ collection: 'connection', ...due })) {
    looked.push({ owned: { owner: entry.owner, connectionId: entry.id }, came: await renewConnection(ctx, entry) });
  }
  const watchesFailed: Owned[] = [];
  for (const entry of await storage.due({ collection: 'watch', ...due })) {
    const connection = await renewWatch(ctx, entry);
    if (connection !== undefined) watchesFailed.push(connection);
  }
  const those = (came: Renewal) => looked.filter((each) => each.came === came).map(({ owned }) => owned);
  return {
    renewed: those('renewed').length,
    signInNeeded: those('sign_in_needed'),
    failed: those('failed'),
    watchesFailed,
  };
}

/** Puts together the routes and the stored connections of an application. It sends nothing and starts no timer. */
export function createApp(input: AppInput): App {
  const ctx = contextOf(input);
  return {
    handle: async (request, caller) => handle(ctx, request, caller),
    open: async (owned) => opened(ctx, owned),
    connections: async (query) => listConnections(ctx, { ...query, limit: pageSize }),
    disconnect: async ({ force = false, ...owned }) => disconnectAll(ctx, owned, force),
    watch: async (asked) => startWatch(ctx, asked),
    unwatch: async (owned) => endWatch(ctx, owned, false),
    options: optionsStore(ctx),
    maintain: async () => maintained(ctx),
  };
}
