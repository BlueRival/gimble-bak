// Which Account fields back which unified company fields, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_account.htm (Name, Website, Industry, Description, NumberOfEmployees, AnnualRevenue,
// ParentId, OwnerId, Phone, Fax, and the parts of BillingAddress and ShippingAddress)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import type { UnifiedFields } from './fields.js';

const billing = ['BillingStreet', 'BillingCity', 'BillingState', 'BillingPostalCode', 'BillingCountry'];
const shipping = ['ShippingStreet', 'ShippingCity', 'ShippingState', 'ShippingPostalCode', 'ShippingCountry'];
const codes = ['BillingCountryCode', 'ShippingCountryCode'];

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
  Phone: 'phones',
  Fax: 'phones',
  ...Object.fromEntries([...billing, ...shipping, ...codes].map((name) => [name, 'addresses'])),
};
