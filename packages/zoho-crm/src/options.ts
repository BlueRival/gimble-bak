import { z } from 'zod';
import { API_VERSION } from './api.js';

const Secret = z.string().min(1);
const secret = Secret.exactOptional();

/** What the operator passes to the Zoho CRM connector. */
export const Options = z
  .strictObject({
    /** The client id of the operator's server-based client. It is the same in every data center. */
    clientId: z.string().min(1),
    /**
     * The client secret. Zoho gives a client another secret in each data center unless the operator chose one for all,
     * so this is one secret, or one for each data center whose users may sign in.
     */
    clientSecret: z.union([
      Secret,
      z
        .strictObject({
          us: secret,
          eu: secret,
          in: secret,
          au: secret,
          jp: secret,
          cn: secret,
          sa: secret,
          ca: secret,
        })
        .readonly(),
    ]),
    /** The data center where sign-in starts. Zoho sends users of most others on to their own. China needs `cn`. */
    dataCenter: z.enum(['us', 'eu', 'in', 'au', 'jp', 'cn', 'sa', 'ca']).default('us'),
    defaultVersion: z.enum([API_VERSION]).exactOptional(),
    timeoutMs: z.number().int().positive().exactOptional(),
  })
  .readonly();
export type Options = z.infer<typeof Options>;
