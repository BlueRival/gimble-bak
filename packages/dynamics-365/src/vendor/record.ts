// The shapes of record answers, from:
// webapi/query/page-results (value, @odata.nextLink)
// webapi/query/select-columns (a lookup column is _name_value, with the table it points to in an annotation)
// webapi/perform-conditional-operations-using-web-api (@odata.etag, the version of a record)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { RemoteId } from '@gimble/server';
import { z } from 'zod';

/** A record id. */
export const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const Id = z.string().regex(guid).pipe(RemoteId);

/** One record: its id, and every column by logical name. */
export const Row = z.object({ id: Id }).catchall(z.json());
export type Row = z.infer<typeof Row>;

/** A record of a table, whose id is in the column `key`. */
export const rowOf = (key: string) =>
  z
    .record(z.string(), z.json())
    .transform((columns) => ({ ...columns, id: columns[key] ?? null }))
    .pipe(Row);

export const pageOf = <T>(item: z.ZodType<T>) =>
  z.looseObject({ value: z.array(item), '@odata.nextLink': z.string().min(1).nullish() });
