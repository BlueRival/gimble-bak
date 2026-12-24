import { z } from 'zod';
import { API_VERSION } from './api.js';

/** What the operator passes to the Freshsales connector. Each account brings its own API key. */
export const Options = z
  .strictObject({
    defaultVersion: z.enum([API_VERSION]).exactOptional(),
    timeoutMs: z.number().int().positive().exactOptional(),
  })
  .readonly();
export type Options = z.infer<typeof Options>;
