// The shapes a Pipedrive field value comes in, from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml
// (POST /activities: the format of custom_fields per field type; GET /organizations/{id}: custom_fields)
import { z } from 'zod';

const Scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** One field value: a scalar, a list of option ids, or an object such as a money or address value. */
export const FieldValue = z.union([Scalar, z.array(z.union([z.number(), z.string()])), z.record(z.string(), Scalar)]);
export type FieldValue = z.infer<typeof FieldValue>;

/** Field values by field code. A value of a shape not listed above reads as null, so one odd value loses no record. */
export const FieldValues = z.record(z.string(), FieldValue.catch(null));
export type FieldValues = z.infer<typeof FieldValues>;

/** The page marker of a version 2 list. */
export const NextCursor = z.looseObject({ next_cursor: z.string().nullish() }).nullish();

/** The page marker of a version 1 list: the offset of the next page, when there are more records. */
export const OffsetPages = z
  .looseObject({
    pagination: z
      .looseObject({ more_items_in_collection: z.boolean().nullish(), next_start: z.number().int().nullish() })
      .nullish(),
  })
  .nullish();
export type OffsetPages = z.infer<typeof OffsetPages>;

const part = z.string().nullish();

/** An address as Pipedrive stores it: the full text in `value` and its parts beside it. */
export const PostalAddress = z.looseObject({
  value: part,
  country: part,
  admin_area_level_1: part,
  admin_area_level_2: part,
  locality: part,
  sublocality: part,
  route: part,
  street_number: part,
  subpremise: part,
  postal_code: part,
});
export type PostalAddress = z.infer<typeof PostalAddress>;
