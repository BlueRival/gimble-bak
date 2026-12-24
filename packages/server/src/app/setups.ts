import { z } from 'zod';
import { fail, type Outcome } from '../contract/outcome.js';
import type { SetupStep } from '../model/setup.js';
import type { Target } from '../runtime/connect.js';
import { continueSetup, startSetup } from '../runtime/setup.js';
import { accountOf, heldBy, keep, missing } from './connections.js';
import { type AppContext, type Caller, type Ended, ShownStep } from './context.js';
import { targetFor } from './options.js';
import type { Entry, EntryKey } from './storage.js';

/** What a page asks for: a new connection to a target, or a new sign-in for a connection that exists. */
export const StartRequest = z.union([
  z.strictObject({ target: z.string().min(1) }).readonly(),
  z.strictObject({ connectionId: z.string().min(1) }).readonly(),
]);
export type StartRequest = z.infer<typeof StartRequest>;

const StoredSetup = z
  .strictObject({
    user: z.string(),
    target: z.string(),
    replaces: z.string().exactOptional(),
    setup: z.string(),
    step: ShownStep,
  })
  .readonly();
type StoredSetup = z.infer<typeof StoredSetup>;

const lifetimeMs = 30 * 60_000;
const gone = fail('not_found', 'This setup has ended or does not exist. Start a new one.');

const keyOf = (id: string): EntryKey => ({ collection: 'setup', id });

type Pending = Exclude<SetupStep, { readonly kind: 'ready' }>;

const shown = (step: Pending): ShownStep =>
  step.kind === 'form'
    ? { kind: 'form', setupId: step.setupId, fields: step.fields }
    : { kind: 'redirect', setupId: step.setupId, url: step.url };

/** The setup of this person, when it has not ended. That of another person does not exist. */
function ownSetup({ vault, in: at }: AppContext, caller: Caller, entry: Entry | undefined): Outcome<StoredSetup> {
  if (entry?.owner !== caller.owner || entry.dueAt <= at(0)) return gone;
  const stored = vault.open(entry, StoredSetup);
  return stored.ok && stored.value.user !== caller.user ? gone : stored;
}

/** What a setup is for. */
interface Purpose {
  readonly target: string;
  readonly replaces?: string;
}

/** Saves the connection of a setup that is ready. */
async function finished(ctx: AppContext, caller: Caller, ready: Purpose & { connection: string; own: Target }) {
  const { target, replaces, connection, own } = ready;
  const account = accountOf({ ...own, connection });
  const kept = await keep(ctx, { owner: caller.owner, target, connection, account, replaces });
  return kept.ok ? ({ ok: true, value: { kind: 'ready', connectionId: kept.value } } as const) : kept;
}

/** What to connect, with the saved connection when there is one already. */
async function purposeOf(ctx: AppContext, { owner }: Caller, asked: StartRequest) {
  if ('target' in asked) return { ok: true, value: { purpose: { target: asked.target }, saved: {} } } as const;
  const held = await heldBy(ctx, { owner, connectionId: asked.connectionId });
  if (!held.ok) return missing;
  const { target, connection } = held.value.stored;
  return { ok: true, value: { purpose: { target, replaces: asked.connectionId }, saved: { connection } } } as const;
}

export async function beginSetup(ctx: AppContext, caller: Caller, asked: StartRequest): Promise<Ended<ShownStep>> {
  const wanted = await purposeOf(ctx, caller, asked);
  if (!wanted.ok) return wanted;
  const { purpose, saved } = wanted.value;
  const target = await targetFor(ctx, purpose.target, caller.owner);
  if (!target.ok) return target;
  const returnUrl = `${ctx.input.publicUrl}/callback`;
  const first = await startSetup({ ...ctx.runtime, ...target.value, ...saved, returnUrl });
  if (!first.ok) return first;
  const { value: step } = first;
  if (step.kind === 'ready')
    return finished(ctx, caller, { ...purpose, connection: step.connection, own: target.value });
  const place = { ...keyOf(step.setupId), owner: caller.owner };
  const stored: StoredSetup = { user: caller.user, ...purpose, setup: step.setup, step: shown(step) };
  await ctx.input.storage.insert({ ...place, value: ctx.vault.seal(place, stored), dueAt: ctx.in(lifetimeMs) });
  return { ok: true, value: stored.step };
}

/** The step a setup is at, for a page that was loaded again. */
export async function readSetup(ctx: AppContext, caller: Caller, setupId: string): Promise<Ended<ShownStep>> {
  const own = ownSetup(ctx, caller, await ctx.input.storage.read(keyOf(setupId)));
  return own.ok ? { ok: true, value: own.value.step } : own;
}

export interface Answered {
  readonly setupId: string;
  readonly answers: Readonly<Record<string, string>>;
}

/** Takes the answers to a step. Under the lock of the setup, so that a sign-in code is sent to the CRM only once. */
export async function answerSetup(
  ctx: AppContext,
  caller: Caller,
  { setupId, answers }: Answered,
): Promise<Ended<ShownStep>> {
  const { storage } = ctx.input;
  const found = ownSetup(ctx, caller, await storage.read(keyOf(setupId)));
  if (!found.ok) return found;
  // Before the lock, because the application may read its own database for it.
  const target = await targetFor(ctx, found.value.target, caller.owner);
  if (!target.ok) return target;
  let next: Ended<SetupStep> = gone;
  await storage.change(keyOf(setupId), async (current) => {
    const own = ownSetup(ctx, caller, current);
    if (!own.ok) return current;
    next = await continueSetup({ ...ctx.runtime, ...target.value, setup: own.value.setup, input: answers });
    if (!next.ok) return current;
    if (next.value.kind === 'ready') return undefined;
    const stored: StoredSetup = { ...own.value, setup: next.value.setup, step: shown(next.value) };
    return { value: ctx.vault.seal(current, stored), dueAt: current.dueAt };
  });
  return afterStep(ctx, caller, { next, own: target.value, purpose: found.value });
}

interface Taken {
  readonly next: Ended<SetupStep>;
  readonly own: Target;
  readonly purpose: Purpose;
}

async function afterStep(
  ctx: AppContext,
  caller: Caller,
  { next, own, purpose: { target, replaces } }: Taken,
): Promise<Ended<ShownStep>> {
  if (!next.ok) return next;
  if (next.value.kind !== 'ready') return { ok: true, value: shown(next.value) };
  const { connection } = next.value;
  return finished(ctx, caller, { target, ...(replaces === undefined ? {} : { replaces }), connection, own });
}
