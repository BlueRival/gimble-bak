// The shape of one HubSpot CRM record and of a page of them, from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-company
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/get-companies
import { z } from 'zod';

export const VendorRecord = z.looseObject({
  id: z.string().min(1),
  /** Every value is a string, or null when the property is empty. */
  properties: z.record(z.string(), z.string().nullable()),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  archived: z.boolean().optional(),
  archivedAt: z.string().optional(),
});
export type VendorRecord = z.infer<typeof VendorRecord>;

export const RecordPage = z.looseObject({
  results: z.array(VendorRecord),
  paging: z.looseObject({ next: z.looseObject({ after: z.string().min(1) }).optional() }).optional(),
});

/** The answer to a batch read. A record that could not be read is left out of `results`. */
export const RecordBatch = z.looseObject({ results: z.array(VendorRecord) });
