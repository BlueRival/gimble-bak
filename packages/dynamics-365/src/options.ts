import { z } from 'zod';
import { API_VERSION } from './api.js';

/** What the operator passes to the Dynamics 365 Sales connector. */
export const Options = z
  .strictObject({
    /** The application (client) id of the operator's Entra ID app registration, open to any organization. */
    clientId: z.string().min(1),
    /** A client secret of the same app registration. */
    clientSecret: z.string().min(1),
    defaultVersion: z.enum([API_VERSION]).exactOptional(),
    timeoutMs: z.number().int().positive().exactOptional(),
  })
  .readonly();
export type Options = z.infer<typeof Options>;
