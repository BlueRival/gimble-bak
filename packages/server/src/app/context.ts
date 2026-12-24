import { z } from 'zod';
import type { JsonObject } from '../contract/json.js';
import type { ClassifiedError } from '../contract/outcome.js';
import { InputField } from '../model/setup.js';
import type { Target } from '../runtime/connect.js';
import type { Runtime } from '../runtime/environment.js';
import type { Storage } from './storage.js';
import type { Vault } from './vault.js';

/** Who sends a request, as the application knows them. */
export interface Caller {
  /** The person. A setup can be finished only by the person who started it. */
  readonly user: string;
  /** The customer that connections belong to, such as the company the person works for. */
  readonly owner: string;
}

export interface AppInput extends Runtime {
  /** The address the routes are under, as the browser sees it, such as `https://app.example.com/crm`. */
  readonly publicUrl: string;
  /** The page of the application that the browser goes to after a sign-in. */
  readonly returnTo: string;
  readonly storage: Storage;
  /** Keys of 32 random bytes. The first encrypts, and all of them decrypt. */
  readonly keys: readonly Uint8Array[];
  /**
   * Gives the connector and options of a target, or undefined when this customer may not use it. `own` holds the
   * options stored for this customer with `options.set`, for the application to combine with its own.
   */
  readonly target: (name: string, owner: string, own: JsonObject | undefined) => Promise<Target | undefined>;
}

/** What the parts of the shared layer have in common. */
export interface AppContext {
  readonly input: AppInput;
  readonly runtime: Runtime;
  readonly vault: Vault;
  /** The time in so many milliseconds, as a storage sorts it. */
  readonly in: (ms: number) => string;
}

/** A success, or an error that may be shown to the caller. */
export type Ended<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Omit<ClassifiedError, 'reference'> & { readonly reference?: string } };

/** A step of a setup without the part that must stay on the server. */
export const ShownStep = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('form'), setupId: z.string(), fields: z.array(InputField).readonly() }).readonly(),
  z.strictObject({ kind: z.literal('redirect'), setupId: z.string(), url: z.string() }).readonly(),
  z.strictObject({ kind: z.literal('ready'), connectionId: z.string() }).readonly(),
]);
export type ShownStep = z.infer<typeof ShownStep>;

/** What a stored connection holds. */
export const StoredConnection = z
  .strictObject({
    target: z.string(),
    connection: z.string(),
    account: z.string().exactOptional(),
    signInNeeded: z.boolean(),
  })
  .readonly();
export type StoredConnection = z.infer<typeof StoredConnection>;
