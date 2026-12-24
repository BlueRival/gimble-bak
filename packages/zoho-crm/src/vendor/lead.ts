// The answer to a lead conversion, from:
// https://www.zoho.com/crm/developer/docs/api/v8/convert-lead.html
import { RemoteId } from '@gimble/server';
import { z } from 'zod';

const Made = z.looseObject({ id: RemoteId });
export const Converted = z.looseObject({
  data: z.tuple([
    z.looseObject({
      details: z.looseObject({ Contacts: Made, Accounts: Made.nullish(), Deals: Made.nullish() }),
    }),
  ]),
});
