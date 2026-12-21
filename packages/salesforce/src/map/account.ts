// Which Account fields back which unified company fields, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_account.htm (Name, Website, Industry, Description, NumberOfEmployees, AnnualRevenue,
// ParentId, OwnerId, Phone, Fax, and the parts of BillingAddress and ShippingAddress)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import type { UnifiedFields } from './fields.js';
import { type Points, pointsUnified } from './points.js';

/** The numbers and addresses of an account. */
export const accountPoints: Points = {
  noun: 'an account',
  phones: { work: 'Phone', fax: 'Fax' },
  addresses: { billing: 'Billing', shipping: 'Shipping' },
};

export const accountUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  Name: 'name',
  Website: 'website',
  Industry: 'industry',
  Description: 'description',
  NumberOfEmployees: 'employeeCount',
  AnnualRevenue: 'annualRevenue',
  ParentId: 'parentCompanyId',
  OwnerId: 'ownerId',
  ...pointsUnified(accountPoints),
};
