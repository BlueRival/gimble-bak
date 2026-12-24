// The answer to a new channel, and the body of a notification, from:
// https://www.zoho.com/crm/developer/docs/api/v8/notifications/enable.html
import { z } from 'zod';

export const Enabled = z.looseObject({
  watch: z
    .array(
      z.looseObject({
        status: z.literal('success'),
        details: z.looseObject({ events: z.array(z.looseObject({ channel_expiry: z.string().nullish() })) }),
      }),
    )
    .min(1),
});

export const Notification = z.looseObject({
  token: z.string().nullish(),
  /** The API name of the module, such as `Leads`. */
  module: z.string(),
  ids: z.array(z.union([z.string().min(1), z.number().int()]).transform(String)),
  /** Such as `insert`. */
  operation: z.string(),
});
