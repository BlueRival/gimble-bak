// The shape of Salesforce's token answer, from:
// https://developer.salesforce.com/docs/atlas.en-us.chatterapi.meta/chatterapi/quickstart_connecting.htm
// (access_token, signature, instance_url, id, token_type, issued_at; no expires_in)
// https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-refresh-token-flow.md (the refresh answer)
import { z } from 'zod';

export const Token = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  /** The scopes, separated by spaces. */
  scope: z.string().optional(),
  /** The org's own host, such as https://example.my.salesforce.com. */
  instance_url: z.url({ protocol: /^https$/ }),
  /** The identity URL: https://login.salesforce.com/id/<org id>/<user id>. */
  id: z.url(),
});
export type Token = z.infer<typeof Token>;
