import { z } from 'zod';
import { API_VERSION } from './api.js';

/** What the operator passes to the HubSpot connector. */
export const Options = z
  .strictObject({
    /** The client id of the operator's HubSpot app. Without it, setup asks for an access token. */
    clientId: z.string().min(1).exactOptional(),
    clientSecret: z.string().min(1).exactOptional(),
    /** The scopes to request. They must match the scopes set on the app. */
    scopes: z.array(z.string().min(1)).min(1).readonly().exactOptional(),
    defaultVersion: z.enum([API_VERSION]).exactOptional(),
    timeoutMs: z.number().int().positive().exactOptional(),
  })
  .refine((options) => (options.clientId === undefined) === (options.clientSecret === undefined), {
    path: ['clientSecret'],
    error: 'Give clientId and clientSecret together, or neither.',
  })
  .readonly();
export type Options = z.infer<typeof Options>;

/**
 * The scopes the supported operations need. `oauth` reads the account details. The companies scopes cover companies,
 * contacts, notes, tasks, calls, meetings and their associations, whose endpoints all accept them. Users are owners,
 * which need `crm.objects.owners.read`. Emails need `sales-email-read` (settled by a call on 2026-12-23).
 */
export const defaultScopes = [
  'oauth',
  'crm.objects.companies.read',
  'crm.objects.companies.write',
  'crm.objects.owners.read',
  'sales-email-read',
] as const;
