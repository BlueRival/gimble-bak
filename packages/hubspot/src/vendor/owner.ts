// The shape of one HubSpot owner and of a page of them, from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owners
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owner
import { z } from 'zod';

export const Owner = z.looseObject({
  id: z.string().min(1),
  /** PERSON or QUEUE. */
  type: z.string(),
  email: z.string().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  archived: z.boolean(),
});
export type Owner = z.infer<typeof Owner>;

export const OwnerPage = z.looseObject({
  results: z.array(Owner),
  paging: z.looseObject({ next: z.looseObject({ after: z.string().min(1) }).optional() }).optional(),
});
