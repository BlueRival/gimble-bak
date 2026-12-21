import { z } from 'zod';
import { API_VERSION, LOGIN_HOST } from './api.js';

/** The login hosts the manifest allows: the shared one, and an org's own My Domain host. */
const loginHost = /^(login\.salesforce\.com|[a-z0-9-]+(\.sandbox)?\.my\.salesforce\.com)$/;

/** What the operator passes to the Salesforce connector. */
export const Options = z
  .strictObject({
    /** The consumer key of the operator's external client app. */
    clientId: z.string().min(1),
    /** The consumer secret of the same app. */
    clientSecret: z.string().min(1),
    /** Where users sign in: `login.salesforce.com` (the default) or an org's My Domain host. */
    loginHost: z
      .string()
      .regex(loginHost, `Use ${LOGIN_HOST} or a My Domain host that ends in .my.salesforce.com.`)
      .exactOptional(),
    defaultVersion: z.enum([API_VERSION]).exactOptional(),
    timeoutMs: z.number().int().positive().exactOptional(),
  })
  .readonly();
export type Options = z.infer<typeof Options>;
