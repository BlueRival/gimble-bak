// The shapes of HubSpot's token and account answers, from:
// https://developers.hubspot.com/docs/api-reference/latest/authentication/manage-oauth-tokens
// https://developers.hubspot.com/docs/api-reference/latest/account/account-information/get-account-details
import { z } from 'zod';

export const Token = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  /** Seconds until the access token expires. */
  expires_in: z.number().int().positive(),
  hub_id: z.number().int().optional(),
  scopes: z.array(z.string()).optional(),
});
export type Token = z.infer<typeof Token>;

export const Account = z.looseObject({
  portalId: z.number().int(),
  portalName: z.string().optional(),
  companyCurrency: z.string().optional(),
  additionalCurrencies: z.array(z.string()).optional(),
  timeZone: z.string().optional(),
});
export type Account = z.infer<typeof Account>;
