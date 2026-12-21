// The shapes of Pipedrive's token and current-user answers, from:
// https://pipedrive.readme.io/docs/marketplace-oauth-authorization
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users/me)
import { z } from 'zod';

export const Token = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  /** Seconds until the access token expires. */
  expires_in: z.number().int().positive(),
  /** The scopes, separated by commas. */
  scope: z.string().optional(),
  /** The company's own host, such as https://example.pipedrive.com. */
  api_domain: z.url({ protocol: /^https$/ }),
});
export type Token = z.infer<typeof Token>;

export const Me = z.looseObject({
  data: z.looseObject({
    company_id: z.number().int().optional(),
    company_name: z.string().nullish(),
    default_currency: z.string().nullish(),
    timezone_name: z.string().nullish(),
  }),
});
export type Me = z.infer<typeof Me>;
