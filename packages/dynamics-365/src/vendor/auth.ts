// The shapes of the token answer and of WhoAmI, from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow
// webapi/reference/whoamiresponse
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { z } from 'zod';

export const Token = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  /** Seconds until the access token expires. */
  expires_in: z.number().int().positive(),
  /** The scopes granted, with spaces between them. */
  scope: z.string().optional(),
});
export type Token = z.infer<typeof Token>;

export const WhoAmI = z.looseObject({ OrganizationId: z.guid() });
