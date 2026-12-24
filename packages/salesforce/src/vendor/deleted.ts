// The answer of the deleted resource of an object, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_getdeleted.htm (deletedRecords,
// each with the id and the time of the deletion, and earliestDateAvailable)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_get_deleted.htm (an example answer)
import { RemoteId } from '@gimble/server';
import { z } from 'zod';
import { salesforceId } from '../api.js';
import { instantOf } from '../map/time.js';

const deletedAt = z.string().transform((value, ctx) => {
  const at = instantOf(value);
  if (at !== undefined) return at;
  ctx.addIssue({ code: 'custom', message: 'The time of a deletion is not a dateTime.' });
  return z.NEVER;
});

export const DeleteLog = z.looseObject({
  deletedRecords: z.array(z.looseObject({ id: z.string().regex(salesforceId).pipe(RemoteId), deletedDate: deletedAt })),
  earliestDateAvailable: z.string().nullish(),
});
export type DeleteLog = z.infer<typeof DeleteLog>;
