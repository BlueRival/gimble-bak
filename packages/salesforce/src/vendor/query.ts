// The answer to a SOQL query, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_query.htm (done, totalSize, records,
// and nextRecordsUrl when more records are left)
import { z } from 'zod';

export const queryOf = <Record extends z.ZodType>(record: Record) =>
  z.looseObject({
    done: z.boolean(),
    records: z.array(record),
    nextRecordsUrl: z.string().min(1).optional(),
  });
