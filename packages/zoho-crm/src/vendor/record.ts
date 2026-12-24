// The shapes of record answers, from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-records.html (a record is its fields by API name)
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (one result per record sent)
// https://www.zoho.com/crm/developer/docs/api/v8/get-deleted-records.html
import { RemoteId } from '@gimble/server';
import { z } from 'zod';

/** A record id: digits only. */
export const zohoId = /^\d+$/;
const Id = z.string().regex(zohoId).pipe(RemoteId);

/** One record: its id, and every other field by API name. */
export const Row = z.object({ id: Id }).catchall(z.json());
export type Row = z.infer<typeof Row>;

/** Which page an answer holds, and whether another follows. */
export const Info = z.looseObject({ page: z.number().nullish(), more_records: z.boolean().nullish() }).nullish();
export type Info = z.infer<typeof Info>;
export const Rows = z.looseObject({ data: z.array(Row), info: Info });
export type Rows = z.infer<typeof Rows>;
export const OneRow = z.looseObject({ data: z.tuple([Row]) });

/** The answer to a write of one record. */
export const Written = z.looseObject({ data: z.tuple([z.looseObject({ details: z.looseObject({ id: Id }) })]) });

const DeletedRow = z.looseObject({ id: Id, deleted_time: z.string() });
export type DeletedRow = z.infer<typeof DeletedRow>;
export const DeletedRows = z.looseObject({
  data: z.array(DeletedRow),
  info: Info,
});
