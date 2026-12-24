// The shape of one record of any object, from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_retrieve.htm (a record is
// its fields by API name, with attributes, the object's type and URL)
import { RemoteId } from '@gimble/server';
import { z } from 'zod';
import { salesforceId } from '../api.js';

/** One record: its id, and every other field it was asked for, by API name. */
export const SObject = z.object({ Id: z.string().min(1) }).catchall(z.json());
export type SObject = z.infer<typeof SObject>;

/** The answer to a create: the id of the new record, which is read back by a query, so it must be a record id. */
export const Created = z.looseObject({ id: z.string().regex(salesforceId).pipe(RemoteId) });
