// The shapes of column definitions, from:
// webapi/query-metadata-web-api
// webapi/reference/attributemetadata, and the page of each type of column
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { z } from 'zod';

const Label = z.looseObject({ UserLocalizedLabel: z.looseObject({ Label: z.string() }).nullish() }).nullish();
const Named = z.looseObject({ Value: z.string().nullish() }).nullish();
const Choice = z.looseObject({ Value: z.number().int(), Label });

export const Column = z.looseObject({
  LogicalName: z.string().min(1),
  AttributeType: z.string().nullish(),
  AttributeTypeName: Named,
  /** The column this one is a part of, such as the text of a choice. */
  AttributeOf: z.string().nullish(),
  IsCustomAttribute: z.boolean().nullish(),
  IsValidForRead: z.boolean().nullish(),
  IsValidForCreate: z.boolean().nullish(),
  IsValidForUpdate: z.boolean().nullish(),
  RequiredLevel: Named,
  DisplayName: Label,
  MaxLength: z.number().int().nullish(),
  FormatName: Named,
  DateTimeBehavior: Named,
  Precision: z.number().int().nullish(),
  /** The tables a lookup can point to. */
  Targets: z.array(z.string()).nullish(),
  OptionSet: z.looseObject({ Options: z.array(Choice).nullish() }).nullish(),
});
export type Column = z.infer<typeof Column>;
export const Columns = z.looseObject({ value: z.array(Column) });

export const Relationships = z.looseObject({
  value: z.array(
    z.looseObject({
      ReferencingAttribute: z.string(),
      ReferencedEntity: z.string(),
      ReferencingEntityNavigationPropertyName: z.string(),
    }),
  ),
});
