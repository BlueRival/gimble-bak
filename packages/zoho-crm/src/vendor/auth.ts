// The shapes of Zoho's token and organization answers, from:
// https://www.zoho.com/crm/developer/docs/api/v8/access-refresh.html
// https://www.zoho.com/crm/developer/docs/api/v8/refresh.html (no refresh token in the answer)
// https://www.zoho.com/crm/developer/docs/api/v8/get-org-data.html
import { z } from 'zod';

export const Token = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  /** Seconds until the access token expires. */
  expires_in: z.number().int().positive(),
  api_domain: z.url({ protocol: /^https$/ }),
});
export type Token = z.infer<typeof Token>;

const Organization = z.looseObject({
  id: z.string().min(1),
  company_name: z.string().nullish(),
  /** The home currency, such as USD. */
  iso_code: z.string().nullish(),
  time_zone: z.string().nullish(),
  /** True when the organization uses more than one currency. */
  mc_status: z.boolean().nullish(),
});
export const Organizations = z.looseObject({ org: z.tuple([Organization]) });
