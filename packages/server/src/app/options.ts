import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { JsonObject, JsonValue } from '../contract/json.js';
import { fail } from '../contract/outcome.js';
import { UsageError } from '../contract/usage-error.js';
import type { Target } from '../runtime/connect.js';
import type { AppContext, Ended } from './context.js';
import type { EntryKey } from './storage.js';

/** A target of one customer. */
export interface OwnedTarget {
  readonly owner: string;
  readonly target: string;
}

/** The connector options that customers bring themselves, such as a client id of their own. */
export interface OptionsStore {
  /** Checks the options with the connector and stores them in place of the ones before. */
  set: (input: OwnedTarget & { readonly options: JsonObject }) => Promise<{ readonly ok: true } | Refused>;
  /** The names of the targets a customer has options for, 100 at most. The options are not given back. */
  list: (query: { readonly owner: string }) => Promise<readonly string[]>;
  /** Gives false when there are none. Connections made with them stop working when their token ends. */
  delete: (key: OwnedTarget) => Promise<boolean>;
}
type Refused = Extract<Ended<void>, { readonly ok: false }>;

const Json: z.ZodType<JsonValue> = z.json();
const Stored = z.strictObject({ target: z.string(), options: z.record(z.string(), Json) }).readonly();

/** Options do not end. */
const never = '9999-12-31T23:59:59.999Z';
const limit = 100;

const noTarget = fail('not_found', 'This CRM cannot be connected here.');

const keyOf = ({ owner, target }: OwnedTarget): EntryKey => ({
  collection: 'options',
  id: createHash('sha256')
    .update(JSON.stringify([owner, target]))
    .digest('base64url'),
});

type Found = { readonly ok: true; readonly value: Target } | Refused;

/** The connector and options of a target, with what this customer brought. */
export async function targetFor({ input, vault }: AppContext, name: string, owner: string): Promise<Found> {
  const entry = await input.storage.read(keyOf({ owner, target: name }));
  const own = entry && vault.open(entry, Stored);
  if (own?.ok === false) return own;
  const target = await input.target(name, owner, own?.value.options);
  return target === undefined ? noTarget : { ok: true, value: target };
}

/** What is wrong with the options, or undefined. */
function faultOf({ connector, options }: Target) {
  try {
    connector.configure(options);
    return undefined;
  } catch (error) {
    if (error instanceof UsageError) return fail('validation_failed', error.message);
    throw error;
  }
}

export function optionsStore({ input, vault }: AppContext): OptionsStore {
  const { storage } = input;
  return {
    set: async ({ owner, target: name, options }) => {
      const target = await input.target(name, owner, options);
      if (target === undefined) return noTarget;
      const fault = faultOf(target);
      if (fault !== undefined) return fault;
      const place = { ...keyOf({ owner, target: name }), owner };
      const content = { value: vault.seal(place, { target: name, options }), dueAt: never };
      const isNew = await storage.insert({ ...place, ...content });
      if (!isNew) await storage.change(place, async () => Promise.resolve(content));
      return { ok: true };
    },
    list: async ({ owner }) => {
      const entries = await storage.list({ collection: 'options', owner, limit });
      const opened = entries.map((entry) => vault.open(entry, Stored));
      return opened.flatMap((each) => (each.ok ? [each.value.target] : [])).toSorted();
    },
    delete: async (key) => storage.change(keyOf(key), async () => Promise.resolve(undefined)),
  };
}
