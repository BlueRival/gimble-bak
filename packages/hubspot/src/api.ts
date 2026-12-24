// Where the HubSpot API lives, from the HubSpot developer documentation:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/guide
// https://developers.hubspot.com/docs/api-reference/latest/authentication/manage-oauth-tokens
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owners

/** The API version every path uses. */
export const API_VERSION = '2026-09';
export const API_BASE = 'https://api.hubapi.com';
export const TOKEN_URL = `https://api.hubspot.com/oauth/${API_VERSION}/token`;
export const REVOKE_URL = `${API_BASE}/oauth/${API_VERSION}/token/revoke`;
export const AUTHORIZE_URL = 'https://app.hubspot.com/oauth/authorize';
export const ACCOUNT_URL = `${API_BASE}/account-info/${API_VERSION}/details`;

/** The path of the records of one object, such as `companies`. */
export const objectsUrl = (object: string) => `${API_BASE}/crm/objects/${API_VERSION}/${object}`;
/** The path of the property definitions of one object. */
export const propertiesUrl = (object: string) => `${API_BASE}/crm/properties/${API_VERSION}/${object}`;
/** The path of the pipelines of one object, by its object type id. */
export const pipelinesUrl = (object: string) => `${API_BASE}/crm/pipelines/${API_VERSION}/${object}`;
/** The path of the owners, the people records are assigned to. */
export const OWNERS_URL = `${API_BASE}/crm/owners/${API_VERSION}`;
/** The path of the associations from one object to another, such as `contacts` to `companies`. */
export const associationsUrl = (from: string, to: string) =>
  `${API_BASE}/crm/associations/${API_VERSION}/${from}/${to}`;
