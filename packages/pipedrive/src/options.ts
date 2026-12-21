import { z } from 'zod';
import { API_VERSION } from './api.js';

/** What the operator passes to the Pipedrive connector. */
export const Options = z
  .strictObject({
    /** The client id of the operator's Pipedrive app. Without it, setup asks for a personal API token. */
    clientId: z.string().min(1).exactOptional(),
    clientSecret: z.string().min(1).exactOptional(),
    defaultVersion: z.enum([API_VERSION]).exactOptional(),
    timeoutMs: z.number().int().positive().exactOptional(),
  })
  .refine((options) => (options.clientId === undefined) === (options.clientSecret === undefined), {
    path: ['clientSecret'],
    error: 'Give clientId and clientSecret together, or neither.',
  })
  .readonly();
export type Options = z.infer<typeof Options>;
