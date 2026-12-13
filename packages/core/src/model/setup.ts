import { z } from 'zod';
import { Attributes, Credentials, LimitRule, TenantSummary } from './connection.js';
import { Instant, SavedConnection, SavedSetup, SetupId, TenantId } from './primitives.js';

/** One input of a setup form. `label` and `help` are text to show to a person. */
export const InputField = z
  .strictObject({
    key: z.string().min(1),
    label: z.string().min(1),
    help: z.string().exactOptional(),
    type: z.enum(['text', 'secret', 'url', 'choice']),
    required: z.boolean(),
    /** Type `choice` only. */
    options: z
      .array(z.strictObject({ value: z.string(), label: z.string() }).readonly())
      .readonly()
      .exactOptional(),
  })
  .readonly();
export type InputField = z.infer<typeof InputField>;

/** What to do next in a setup. Store `setup` on your server and never send it to a browser. */
export const SetupStep = z.discriminatedUnion('kind', [
  z
    .strictObject({
      kind: z.literal('form'),
      setupId: SetupId,
      setup: SavedSetup,
      fields: z.array(InputField).readonly(),
    })
    .readonly(),
  z.strictObject({ kind: z.literal('redirect'), setupId: SetupId, setup: SavedSetup, url: z.string() }).readonly(),
  z.strictObject({ kind: z.literal('ready'), connection: SavedConnection }).readonly(),
]);
export type SetupStep = z.infer<typeof SetupStep>;

/** What is inside a `SavedSetup`. */
export const SetupData = z
  .strictObject({
    format: z.literal(1),
    setupId: SetupId,
    returnUrl: z.string(),
    /** Present when the setup signs in again for a connection that exists. */
    restarts: z
      .strictObject({
        tenantId: TenantId,
        connectorVersion: z.string().min(1),
        limitsOverride: z.array(LimitRule).readonly().exactOptional(),
      })
      .readonly()
      .exactOptional(),
    waitingFor: z.enum(['inputs', 'return', 'account']),
    attributes: Attributes,
    pkceVerifier: z.string().exactOptional(),
    /** Present while the user chooses an account. */
    signedIn: z
      .strictObject({ credentials: Credentials, tenants: z.array(TenantSummary).readonly() })
      .readonly()
      .exactOptional(),
    expiresAt: Instant,
  })
  .readonly();
export type SetupData = z.infer<typeof SetupData>;
