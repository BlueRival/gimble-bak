// The shapes of a batch read and a batch create of associations, from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/batch/ and there
// the pages get-associations and create-associations-labeled
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import { z } from 'zod';

/** The reference gives ids as text and the guide's example as numbers, so both are read as text. */
const Id = z.union([z.string().min(1), z.number().int()]).transform(String);

export const AssociationType = z.looseObject({ category: z.string(), typeId: z.number().int() });
export type AssociationType = z.infer<typeof AssociationType>;

/** One record another is associated with, and the types of the associations. */
const Associated = z.looseObject({ toObjectId: Id, associationTypes: z.array(AssociationType) });
export type Associated = z.infer<typeof Associated>;

/** One record's associations. `paging` is there only when more pages follow. */
const Associations = z.looseObject({
  from: z.looseObject({ id: Id }),
  to: z.array(Associated),
  paging: z.looseObject({ next: z.looseObject({ after: z.string().min(1) }).optional() }).optional(),
});

/** The body of a 200 and of a 207. A 207 also lists errors, for records whose associations were not read. */
export const AssociationBatch = z.looseObject({ results: z.array(Associations) });

/** The body of a 201 and of a 207. A 207 lists errors, for associations that were not made. */
export const CreatedAssociations = z.looseObject({ errors: z.array(z.looseObject({})).optional() });
